import { SearchX } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <section className="flex flex-col items-center gap-4 py-16 text-center">
      <SearchX aria-hidden="true" className="size-12 text-muted-foreground" />
      <h2 className="text-xl font-semibold">This page doesn't exist</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        The link may be outdated. Head back to the checker to verify an address.
      </p>
      <Button asChild>
        <Link to="/">Go to Check</Link>
      </Button>
    </section>
  );
}
