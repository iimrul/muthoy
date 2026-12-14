import PageSkeleton from '../../components/PageSkeleton';

// Batch 3 §8 — the route's loading state. Next renders this while the server
// component awaits its query, so the shell stays on screen and the region says
// what it is waiting for rather than going blank.
//
// Inside the sign-in card the hero is only a heading and the outline is a
// short form (app/globals.css, the sign-in world).

export default function Loading() {
  return <PageSkeleton label="the sign-in page" variant="form" />;
}
