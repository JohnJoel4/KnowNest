import { RequireAuth } from "@/components/require-auth";
import { WorkspaceShell } from "@/components/workspace/shell";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <WorkspaceShell>{children}</WorkspaceShell>
    </RequireAuth>
  );
}
