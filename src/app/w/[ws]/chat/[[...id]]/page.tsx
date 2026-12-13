"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { ChatApp } from "@/components/chat/chat-app";

export default function ChatPage() {
  const { id } = useParams<{ id?: string[] }>();
  const initial = id?.[0] && /^[0-9a-f-]{36}$/i.test(id[0]) ? id[0] : null;
  return (
    <Suspense>
      <ChatApp initialId={initial} />
    </Suspense>
  );
}
