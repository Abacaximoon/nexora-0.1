import { lazy, Suspense } from 'react';
import { SkeletonList } from '@/components/ui/display';
import { useIsBeta } from '@/features/ui/variant';
import { HomePage } from './HomePage';

// A Minimalista nunca baixa a Home Beta.
const BetaHome = lazy(() => import('@/features/beta/BetaHome'));

export function HomeRoute() {
  return useIsBeta() ? (
    <Suspense fallback={<SkeletonList />}>
      <BetaHome />
    </Suspense>
  ) : (
    <HomePage />
  );
}
