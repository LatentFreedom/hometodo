import { Suspense } from 'react';
import { SearchClient } from './search-client';

export default function SearchPage() {
  // useSearchParams needs a Suspense boundary in a static export
  return (
    <Suspense fallback={null}>
      <SearchClient />
    </Suspense>
  );
}
