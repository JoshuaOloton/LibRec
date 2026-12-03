import { notFound, redirect } from "next/navigation";

/** Editing happens in the side panel on Manage books; this address still works. */
export default async function EditBookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  redirect(`/admin/books?edit=${id}`);
}
