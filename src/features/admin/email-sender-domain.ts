export function emailSenderDomain(sender: string): string | undefined {
  const address = (sender.match(/<([^<>]+)>\s*$/)?.[1] ?? sender).trim();
  const separator = address.lastIndexOf('@');

  if (separator < 1 || separator === address.length - 1) {
    return undefined;
  }

  return address.slice(separator + 1).toLowerCase();
}
