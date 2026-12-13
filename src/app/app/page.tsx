import type { Metadata } from "next";
import { RequireAuth } from "@/components/require-auth";
import { WorkspacePicker } from "@/components/workspace/picker";

export const metadata: Metadata = { title: "Workspaces" };

export default function AppHome() {
  return (
    <RequireAuth>
      <WorkspacePicker />
    </RequireAuth>
  );
}
