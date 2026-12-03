import { BookCardSkeleton } from "@/components/book-card";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading catalogue">
      <div className="border-b border-line bg-surface">
        <div className="wrap flex flex-col gap-5 pt-10 pb-8">
          <div className="skeleton h-10 w-48 rounded-md" />
          <div className="skeleton h-[52px] w-full rounded-xl" />
        </div>
      </div>
      <div className="wrap grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-[22px] gap-y-7 pt-9 pb-[72px] sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
        {Array.from({ length: 12 }, (_, i) => (
          <BookCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
