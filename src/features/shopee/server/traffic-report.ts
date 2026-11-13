import { trafficReportSchema, type TrafficReport } from '../traffic-report';
import { downloadPublicFile } from './remote-file';

/** Traffic reports describe one period and provide independent counts. */
export async function collectTrafficReport(
  shopId: number,
  applicationId: string,
  collectedAt: Date,
): Promise<TrafficReport | null> {
  if (!process.env.SHOPEE_TRAFFIC_REPORT_URL) return null;
  const url = new URL(process.env.SHOPEE_TRAFFIC_REPORT_URL);
  url.searchParams.set('shopId', String(shopId));
  const downloaded = await downloadPublicFile(
    url.toString(),
    [url.hostname],
    5_000_000,
    process.env.SHOPEE_TRAFFIC_REPORT_TOKEN,
  );
  const report = trafficReportSchema.parse(JSON.parse(downloaded.bytes.toString('utf8')));
  const end = Date.parse(report.end);
  const cutoff = collectedAt.getTime();
  if (
    report.shopId !== shopId ||
    report.applicationId !== applicationId ||
    !Number.isFinite(end) ||
    !Number.isFinite(cutoff) ||
    end > cutoff ||
    end < cutoff - 7 * 24 * 60 * 60_000
  ) {
    throw new Error('Traffic report is incompatible or outside the collection window.');
  }

  return report;
}
