import PageSkeleton from '../components/PageSkeleton';

// Batch 3 §8 — the route's loading state. Next renders this while the server
// component awaits its query, so the shell stays on screen and the region says
// what it is waiting for rather than going blank.
//
// THE ROOT FALLBACK. Next shows this file for the dashboard AND for any route
// below it that has no loading file of its own, so the sentence names no page:
// "Loading the dashboard…" over a page that is not the dashboard is wrong. The
// outline is the dashboard's, the page this file is shown for most often.

export default function Loading() {
  return <PageSkeleton label="the page" variant="dashboard" />;
}
