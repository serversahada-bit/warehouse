import { Suspense } from 'react';
import RequestList from '@/components/RequestList';
import { Loading } from '@/components/ui';

export default function InboundProductPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RequestList tipe="INBOUND" />
    </Suspense>
  );
}
