import PageSkeleton from '../../../components/PageSkeleton';

// The one-account loading state: the same hero and detail shape the page
// draws, so nothing jumps. Without this file the list's skeleton showed.

export default function Loading() {
  return <PageSkeleton label="this account" variant="detail" />;
}
