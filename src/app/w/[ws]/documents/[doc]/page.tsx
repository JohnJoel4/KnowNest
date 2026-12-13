"use client";

import { useParams } from "next/navigation";
import { DocumentView } from "@/components/knowledge/document-view";

export default function DocumentPage() {
  const { doc } = useParams<{ doc: string }>();
  return <DocumentView key={doc} docId={doc} />;
}
