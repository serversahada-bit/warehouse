import { Suspense } from 'react';
import RequestList from '@/components/RequestList';
import { Loading } from '@/components/ui';

export default function OutboundProductPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RequestList tipe="OUTBOUND" />
    </Suspense>
  );
}
