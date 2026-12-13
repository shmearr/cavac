import { RoutePlannerApp } from '@/components/RoutePlannerApp';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const initialTimeIso = new Date().toISOString();
  return <RoutePlannerApp initialTimeIso={initialTimeIso} />;
}
