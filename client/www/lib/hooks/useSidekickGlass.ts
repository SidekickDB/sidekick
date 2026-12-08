// SidekickDB: the dashboard's style. Importing this module loads
// styles/dashboard.css (Solid Glass); a page that calls the hook imports it,
// so only dashboard pages load the stylesheet. The hook itself does nothing:
// the call marks the page as one of the dashboard's.
import '@/styles/dashboard.css';

export function useSidekickGlass() {}
