/**
 * Searchable single-select — a plain `<Select>` with 100+ options makes the
 * user scroll a long unfiltered list to find one role/employee. This filters
 * as you type, using the same `cmdk` primitive the global ⌘K search already
 * uses, so it matches the existing design system rather than introducing a
 * second one.
 */
import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";

export type ComboboxOption = {
  value: string;
  label: string;
  /** Shown muted, next to the label — a department, role scope, etc. */
  hint?: string;
  /** Groups options under a heading, e.g. by department or resource. */
  group?: string;
};

type ComboboxProps = {
  options: ComboboxOption[];
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
  /** When given, typing something that is not listed offers to add it. */
  onCreate?: (text: string) => void;
};

/**
 * For long place lists: match what was typed, in order. The default fuzzy match
 * ranked unrelated towns first ("Pimpri" found "Mangrulpir").
 */
function bySubstring(value: string, term: string): number {
  if (value.endsWith("__add")) return 0.01; // "Add …" stays, below real matches
  const text = value.split("|~|")[0]!.toLowerCase();
  const t = term.trim().toLowerCase();
  return !t || text.startsWith(t) ? 1 : text.includes(t) ? 0.5 : 0;
}

export function Combobox({
  options,
  value,
  onChange,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "No match.",
  disabled,
  loading,
  className,
  onCreate,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = search.trim().replace(/\s+/g, " ");
  const canCreate = !!onCreate && typed.length >= 2 && !options.some((o) => o.label.toLowerCase() === typed.toLowerCase());
  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const grouped = useMemo(() => {
    const groups = new Map<string, ComboboxOption[]>();
    for (const opt of options) {
      const key = opt.group ?? "";
      const list = groups.get(key) ?? [];
      list.push(opt);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [options]);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setSearch(""); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || loading}
          className={cn("w-full justify-between h-9 text-sm font-normal", className)}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {loading ? "Loading…" : selected ? selected.label : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command {...(onCreate ? { filter: bySubstring } : {})}>
          <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={setSearch} className="h-9 text-sm" />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {grouped.map(([group, opts]) => (
              <CommandGroup key={group || "_"} heading={group || undefined}>
                {opts.map((opt) => (
                  <CommandItem
                    key={opt.value}
                    value={onCreate ? `${opt.label} ${opt.hint ?? ""}|~|${opt.value}` : `${opt.label} ${opt.hint ?? ""} ${opt.value}`}
                    onSelect={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className="cursor-pointer"
                  >
                    <Check
                      className={cn(
                        "mr-2 size-3.5",
                        value === opt.value ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="truncate">{opt.label}</span>
                    {opt.hint && (
                      <span className="ml-2 text-xs text-muted-foreground truncate">{opt.hint}</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {canCreate && (
              <CommandGroup>
                <CommandItem value={`${typed} __add`} onSelect={() => { onCreate!(typed); setOpen(false); }} className="cursor-pointer">
                  <Plus className="mr-2 size-3.5" /> Add “{typed}”
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
