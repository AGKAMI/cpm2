/*
From Uiverse.io by ahmedyasserdev - https://uiverse.io/ahmedyasserdev/funny-treefrog-48
MIT License, Copyright (c) ahmedyasserdev (Ahmed Yasser)

Adapted to this app's React conventions and theme system: the pill
shape, icon placement, focus-border sweep and clear button are the
source element's; every colour resolves through theme tokens
(paper-raised surface, ink ramp, primary focus border) so all nine
palettes and both cabin modes restyle it like any other field.
*/
"use client";

import type { FormEvent, RefObject } from "react";

type SearchInputProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
};

export function SearchInput({
  id,
  name,
  value,
  onChange,
  placeholder = "Search...",
  ariaLabel,
  inputRef,
  className = "",
}: SearchInputProps) {
  const handleSubmit = (event: FormEvent) => event.preventDefault();

  return (
    <form className={`relative ${className}`} onSubmit={handleSubmit} role="search">
      <button
        type="submit"
        aria-label="Search"
        className="absolute left-2 top-1/2 -translate-y-1/2 p-1"
      >
        <svg
          width="17"
          height="16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-labelledby="search"
          className="h-5 w-5 text-ink-soft"
        >
          <path
            d="M7.667 12.667A5.333 5.333 0 107.667 2a5.333 5.333 0 000 10.667zM14.334 14l-2.9-2.9"
            stroke="currentColor"
            strokeWidth="1.333"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <input
        id={id}
        ref={inputRef}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        spellCheck={false}
        type="text"
        className="w-full rounded-full border-2 border-transparent bg-paper-raised py-3 pl-10 pr-10 text-[13px] text-ink shadow-md outline-none transition-all duration-300 placeholder:text-ink-faint focus:border-primary"
      />
      {value !== "" && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-5 text-ink-soft transition-colors hover:text-ink"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </form>
  );
}
