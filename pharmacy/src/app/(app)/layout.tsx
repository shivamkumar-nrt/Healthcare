import AppContentWrapper from '@/components/AppContentWrapper';
import { RBACProvider } from '@/lib/rbacStore';

/**
 * The signed-in shell. Everything under this group runs with a live session:
 * the middleware has already checked for one before the request reached here,
 * and RBACProvider resolves who that session belongs to.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RBACProvider>
      <AppContentWrapper>{children}</AppContentWrapper>
    </RBACProvider>
  );
}
