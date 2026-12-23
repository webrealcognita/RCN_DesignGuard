"use client";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import PageProblem from "@/components/PageProblem";

/** Any page in the shell that fails while loading: the menu stays, and "Try again" asks the server again. */
export default function ShellError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  useEffect(() => console.error(error), [error]);
  return <PageProblem retry={() => startTransition(() => { router.refresh(); reset(); })} />;
}
