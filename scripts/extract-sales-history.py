"""Read the minimal import fields from a Hotmart OOXML report, including mislabeled .xls files."""

import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
MAX_SOURCE_BYTES = 32 * 1024 * 1024
MAX_XML_BYTES = 128 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 256
MAX_XML_DEPTH = 64
MAX_ROWS = 100_001
MAX_SHARED_STRINGS = 1_000_000
MAX_EXTRACTED_CHARS = 16 * 1024 * 1024
CELL_REFERENCE = re.compile(r"([A-Z]{1,3})([1-9][0-9]{0,6})\Z")
FIELDS = {
    "A": ("Nome do Produto", "productName"),
    "E": ("Transação", "transaction"),
    "Q": ("Data de Venda", "soldAt"),
    "R": ("Data de Confirmação", "confirmedAt"),
    "S": ("Status", "status"),
    "T": ("Nome", "name"),
    "V": ("Email", "email"),
    "AH": ("Código do Produto", "productId"),
}


def xml_chunks(archive, name, limit):
    if archive.getinfo(name).file_size > limit:
        raise ValueError("Workbook XML exceeds its size limit")
    size = 0
    tail = ""
    with archive.open(name) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as stream:
        while chunk := stream.read(65536):
            size += len(chunk.encode("utf-8"))
            combined = tail + chunk
            if size > limit or "\0" in chunk or "<!DOCTYPE" in combined:
                raise ValueError("Workbook XML contains unsupported content")
            tail = combined[-8:]
            yield chunk


def xml_elements(archive, name, path):
    parser = ET.XMLPullParser(events=("start", "end"))
    stack = []
    for chunk in xml_chunks(archive, name, MAX_XML_BYTES):
        parser.feed(chunk)
        for event, element in parser.read_events():
            if event == "start":
                stack.append(element)
                if len(stack) > MAX_XML_DEPTH:
                    raise ValueError("Workbook XML is nested too deeply")
            else:
                if len(stack) == len(path) and all(node.tag == tag for node, tag in zip(stack, path)):
                    yield element
                    stack[-2].remove(element)
                stack.pop()
    parser.close()


def metadata(archive, name):
    return ET.fromstring("".join(xml_chunks(archive, name, 256 * 1024)))


def spreadsheet_tags(*names):
    return tuple(f"{{{NS['m']}}}{name}" for name in names)


def extract(source):
    with zipfile.ZipFile(source) as archive:
        names = archive.namelist()
        if len(names) > MAX_ARCHIVE_ENTRIES or len(set(names)) != len(names):
            raise ValueError("Unexpected workbook entries")
        workbook = metadata(archive, "xl/workbook.xml")
        sheets = workbook.findall("m:sheets/m:sheet", NS)
        if len(sheets) != 1 or sheets[0].get("name") != "Report":
            raise ValueError("Expected a single Report worksheet")
        relationships = metadata(archive, "xl/_rels/workbook.xml.rels")
        relationship_id = sheets[0].get(
            "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        )
        matches = [r for r in relationships if relationship_id and r.get("Id") == relationship_id]
        if len(matches) != 1 or matches[0].get("TargetMode", "Internal") != "Internal":
            raise ValueError("Invalid worksheet relationship")
        target = matches[0].get("Target", "")
        sheet_path = target[1:] if target.startswith("/") else "xl/" + target
        if not re.fullmatch(r"xl/worksheets/sheet[1-9][0-9]*\.xml", sheet_path):
            raise ValueError("Invalid worksheet path")
        strings = []
        if "xl/sharedStrings.xml" in names:
            for item in xml_elements(archive, "xl/sharedStrings.xml", spreadsheet_tags("sst", "si")):
                if len(strings) >= MAX_SHARED_STRINGS:
                    raise ValueError("Too many shared strings")
                strings.append("".join(t.text or "" for t in item.iterfind(".//m:t", NS)))
        result = []
        previous_row = 0
        extracted_chars = 0
        for position, row in enumerate(
            xml_elements(archive, sheet_path, spreadsheet_tags("worksheet", "sheetData", "row")),
            start=1,
        ):
            if position > MAX_ROWS:
                raise ValueError("Too many report rows")
            raw_number = row.get("r", "")
            if not re.fullmatch(r"[1-9][0-9]{0,6}", raw_number):
                raise ValueError("Invalid report row number")
            row_number = int(raw_number)
            if row_number <= previous_row or row_number > 1_048_576:
                raise ValueError("Out-of-order report row")
            previous_row = row_number
            values = {}
            for cell in row.iterfind("m:c", NS):
                reference = CELL_REFERENCE.fullmatch(cell.get("r", ""))
                if not reference or reference[2] != raw_number:
                    raise ValueError("Invalid report cell reference")
                column = reference[1]
                if column not in FIELDS:
                    continue
                if column in values or cell.find("m:f", NS) is not None:
                    raise ValueError("Import fields must have one literal source value")
                value = cell.findtext("m:v", "", NS)
                if cell.get("t") == "s":
                    if not re.fullmatch(r"[0-9]{1,7}", value) or int(value) >= len(strings):
                        raise ValueError("Invalid shared string reference")
                    value = strings[int(value)]
                elif cell.get("t") == "inlineStr":
                    value = "".join(t.text or "" for t in cell.iterfind(".//m:t", NS))
                values[column] = value
                extracted_chars += len(value)
                if extracted_chars > MAX_EXTRACTED_CHARS:
                    raise ValueError("Report values exceed their size limit")
            if position == 1:
                if any(values.get(col) != title for col, (title, _) in FIELDS.items()):
                    raise ValueError("Unexpected Hotmart report columns")
            elif any(values.values()):
                result.append({"sourceRow": row_number, **{
                    field: values.get(col, "") for col, (_, field) in FIELDS.items()
                }})
        if not result:
            raise ValueError("Report contains no sales")
        return result


if __name__ == "__main__":
    try:
        if len(sys.argv) == 2:
            with open(sys.argv[1], "rb") as report:
                source = report.read(MAX_SOURCE_BYTES + 1)
        elif len(sys.argv) == 1:
            source = sys.stdin.buffer.read(MAX_SOURCE_BYTES + 1)
        else:
            raise ValueError("Expected one report path or standard input")
        if not source or len(source) > MAX_SOURCE_BYTES:
            raise ValueError("Report exceeds its size limit")
        sys.stdout.buffer.write(json.dumps(extract(io.BytesIO(source)), ensure_ascii=False).encode("utf-8"))
    except Exception as error:
        # Do not print source values or personal data in terminal errors.
        print(f"Sales extraction failed: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
