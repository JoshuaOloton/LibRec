"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field, inputClasses, labelClasses } from "@/components/ui/field";
import { genreLabel } from "@/lib/utils";
import type { BookFormState } from "@/server/actions/admin-books";

export type BookFormDefaults = {
  title?: string;
  author?: string;
  genres?: string[];
  description?: string;
  publicationYear?: string;
  isbn?: string;
  coverUrl?: string;
};

type Props = {
  action: (prev: BookFormState, formData: FormData) => Promise<BookFormState>;
  /** Every genre already in the catalogue, offered as checkboxes. */
  genreOptions: string[];
  defaults?: BookFormDefaults;
  submitLabel: string;
  cancelHref?: string;
};

/** The staff "Book details" form (FR10), laid out for the side panel beside the books table. */
export function BookForm({ action, genreOptions, defaults = {}, submitLabel, cancelHref = "/admin/books" }: Props) {
  const [state, formAction, pending] = useActionState<BookFormState, FormData>(action, {});
  const errors = state.fieldErrors ?? {};
  // After a failed submit, keep what the admin typed.
  const v = (key: Exclude<keyof BookFormDefaults, "genres"> | "newGenres") => {
    const typed = state.values?.[key];
    if (typeof typed === "string") return typed;
    return key === "newGenres" ? undefined : defaults[key];
  };
  const checked = (state.values?.genres as string[] | undefined) ?? defaults.genres ?? [];
  // Genres typed or checked earlier that are not in the catalogue yet still need a checkbox.
  const options = [...new Set([...genreOptions, ...checked])].sort();

  return (
    <form action={formAction} className="flex flex-col gap-3.5" noValidate>
      {state.error && (
        <p role="alert" className="rounded-[10px] border border-late-line bg-late-bg px-3 py-2.5 text-sm font-medium text-late">
          {state.error}
        </p>
      )}

      <Field label="Title" name="title" defaultValue={v("title")} error={errors.title} placeholder="e.g. Things Fall Apart" required />
      <Field label="Author" name="author" defaultValue={v("author")} error={errors.author} placeholder="e.g. Chinua Achebe" required />

      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <Field
            label="Year"
            name="publicationYear"
            inputMode="numeric"
            defaultValue={v("publicationYear")}
            error={errors.publicationYear}
            placeholder="1958"
          />
        </div>
        <div className="min-w-0 flex-1">
          <Field label="ISBN-10" name="isbn" defaultValue={v("isbn")} error={errors.isbn} placeholder="Optional" />
        </div>
      </div>

      <fieldset aria-describedby={errors.genres ? "genres-error" : undefined} className="flex flex-col gap-1.5">
        <legend className={`${labelClasses} mb-1.5`}>Subjects</legend>
        <ul className="grid max-h-48 grid-cols-1 overflow-y-auto rounded-[10px] border border-line-2 bg-surface px-3 py-1 min-[420px]:grid-cols-2">
          {options.map((g) => (
            <li key={g}>
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" name="genres" value={g} defaultChecked={checked.includes(g)} className="size-4 accent-accent-fill" />
                {genreLabel(g)}
              </label>
            </li>
          ))}
        </ul>
        {errors.genres && (
          <p id="genres-error" className="text-[13px] text-late">
            {errors.genres}
          </p>
        )}
      </fieldset>
      <Field
        label="Other subjects"
        name="newGenres"
        defaultValue={v("newGenres")}
        hint="Optional. Separate with commas, e.g. african literature, poetry."
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="description" className={labelClasses}>
          Description
        </label>
        <textarea
          id="description"
          name="description"
          rows={4}
          defaultValue={v("description")}
          placeholder="A short summary readers will see on the book page"
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? "description-error" : "description-hint"}
          className={inputClasses}
        />
        {errors.description ? (
          <p id="description-error" className="text-[13px] text-late">
            {errors.description}
          </p>
        ) : (
          <p id="description-hint" className="text-[13px] text-muted">
            Suggestions use the description, so a few sentences help.
          </p>
        )}
      </div>

      <Field
        label="Cover image link"
        name="coverUrl"
        type="url"
        defaultValue={v("coverUrl")}
        error={errors.coverUrl}
        hint="Optional. Without one, LibRec draws a cover from the title."
      />

      <div className="flex flex-wrap gap-2.5 pt-1">
        <Button type="submit" disabled={pending} className="flex-1">
          {pending ? "Saving…" : submitLabel}
        </Button>
        <Link href={cancelHref} className={buttonClasses("secondary")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
