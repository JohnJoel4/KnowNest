"use client";

import { useParams } from "next/navigation";
import { KnowledgeBaseDetail } from "@/components/knowledge/kb-detail";

export default function KnowledgeBasePage() {
  const { kb } = useParams<{ kb: string }>();
  return <KnowledgeBaseDetail key={kb} kbId={kb} />;
}
