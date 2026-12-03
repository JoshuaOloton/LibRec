import { redirect } from "next/navigation";

/** Adding a book happens in the side panel on Manage books; this address still works. */
export default function NewBookPage() {
  redirect("/admin/books?add=1");
}
