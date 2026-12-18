import Link from "next/link";
import { PageHero } from "@/components/site/PageHero";

export default function NotFound() {
  return (
    <PageHero eyebrow="404" title="Nothing at this address" lede="This page does not exist.">
      <Link href="/" className="ob-pill">
        Back to the start
      </Link>
    </PageHero>
  );
}
