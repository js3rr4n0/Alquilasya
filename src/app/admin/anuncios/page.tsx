import type { Metadata } from "next";
import { AdminListings } from "@/views/AdminListings";

export const metadata: Metadata = { title: "Anuncios · Administración", robots: { index: false, follow: false } };

export default function Page() {
  return <AdminListings />;
}
