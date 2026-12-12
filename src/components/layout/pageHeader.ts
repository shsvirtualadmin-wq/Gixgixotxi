// These public pages supply their own back button and navigation controls.
export function hasPageHeader(pathname: string): boolean {
  return /^\/(?:u|profile|users?)\/[^/]+\/*$/i.test(pathname);
}
