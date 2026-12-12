// These public pages supply their own back button and navigation controls.
export function hasPageHeader(pathname: string): boolean {
  return /^\/(?:commons\/guidelines|guidelines|material|study-material|(?:u|profile|users?)\/[^/]+)\/*$/i.test(pathname);
}
