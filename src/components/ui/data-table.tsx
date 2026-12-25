/**
 * Enterprise data table.
 *
 * Sorting, filtering, pagination, column visibility, sticky header, row and
 * bulk actions, CSV/Excel export, search, and a responsive card mode.
 *
 * ── Two decisions worth stating ──────────────────────────────────────────────
 *
 * 1. CLIENT-SIDE BY DEFAULT, SERVER-SIDE WHEN ASKED. Every queue RPC already
 *    caps its result (`least(p_limit, 200)`), so the common case is a page of
 *    data that is already in memory — sorting it on the server would be a round
 *    trip to reorder 50 rows. Pass `serverSide` for the genuinely large sets.
 *
 * 2. NO HORIZONTAL PAGE SCROLL, EVER. Below `md` the table becomes a card list
 *    rather than a scrollable grid. A 9-column loan queue on a 375px phone is
 *    unusable as a table no matter how it scrolls, and a horizontally scrolling
 *    PAGE (rather than container) is the single most common mobile defect.
 */
import * as React from "react";
import {
  ArrowUpDown, ArrowUp, ArrowDown, Search, SlidersHorizontal,
  Download, ChevronLeft, ChevronRight, X, Check,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { exportRows, type ExportColumn } from "@/lib/export.ts";
import { useCanExport } from "@/permissions/exports.ts";
import { Button } from "./button.tsx";
import { Input } from "./input.tsx";
import { Checkbox } from "./checkbox.tsx";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem,
  DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuItem,
} from "./dropdown-menu.tsx";
import { TableSkeleton } from "./skeleton.tsx";
import { EmptyState } from "./empty-state.tsx";

// ── Types ────────────────────────────────────────────────────────────────────

export type Column<T> = {
  /** Stable key; also the CSV header when `header` is not a string. */
  id: string;
  header: string;
  /** Cell renderer. Return a string for the default text cell. */
  cell: (row: T) => React.ReactNode;
  /** Value used for sorting and export. Omit to make the column inert. */
  value?: (row: T) => string | number | null;
  sortable?: boolean;
  /** Hidden by default but available in the column picker. */
  hidden?: boolean;
  /** Kept out of the card view on mobile — for low-signal columns. */
  hideOnMobile?: boolean;
  align?: "left" | "right" | "center";
  width?: string;
};

export type BulkAction<T> = {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: (rows: T[]) => void;
  destructive?: boolean;
};

type DataTableProps<T> = {
  data: T[] | undefined;
  columns: Column<T>[];
  /** Stable row identity. Required for selection to survive re-sorting. */
  getRowId: (row: T) => string;

  isLoading?: boolean;
  error?: Error | null;
  onRetry?: () => void;

  /** Rendered when there is genuinely nothing (not merely filtered out). */
  emptyState?: React.ReactNode;

  searchable?: boolean;
  searchPlaceholder?: string;
  /** Fields to match. Defaults to every column with a `value`. */
  searchKeys?: string[];

  selectable?: boolean;
  bulkActions?: BulkAction<T>[];

  rowActions?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;

  pageSize?: number;
  exportFileName?: string;
  /** Turns off client sorting/filtering; the caller owns them. */
  serverSide?: boolean;

  /**
   * Row to jump to and briefly highlight — set this to a just-created row's
   * id right after a successful create. Without it, a new row lands wherever
   * sort order puts it, which on an alphabetically-sorted, multi-page table
   * is very often off the visible first page: the create genuinely
   * succeeded, but nothing on screen changes, and it reads as if it silently
   * failed. Change the value (even to the same id) to re-trigger the jump.
   */
  focusRowId?: string | null;

  className?: string;
  /** Accessible name for the table. */
  caption?: string;
};

type SortState = { id: string; dir: "asc" | "desc" } | null;

// ── Component ────────────────────────────────────────────────────────────────

export function DataTable<T>({
  data,
  columns,
  getRowId,
  isLoading = false,
  error = null,
  onRetry,
  emptyState,
  searchable = true,
  searchPlaceholder = "Search…",
  searchKeys,
  selectable = false,
  bulkActions = [],
  rowActions,
  onRowClick,
  pageSize = 25,
  exportFileName = "export",
  serverSide = false,
  focusRowId = null,
  className,
  caption,
}: DataTableProps<T>) {
  const canExport = useCanExport();
  const [search, setSearch] = React.useState("");
  const [sort, setSort] = React.useState<SortState>(null);
  const [page, setPage] = React.useState(0);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [hidden, setHidden] = React.useState<Set<string>>(
    () => new Set(columns.filter((c) => c.hidden).map((c) => c.id)),
  );
  const [highlightId, setHighlightId] = React.useState<string | null>(null);

  const visibleColumns = columns.filter((c) => !hidden.has(c.id));

  // ── Filter ─────────────────────────────────────────────────────────────────
  const filtered = React.useMemo(() => {
    if (!data) return [];
    if (serverSide || !search.trim()) return data;

    const term = search.trim().toLowerCase();
    const searchable = columns.filter(
      (c) => c.value && (!searchKeys || searchKeys.includes(c.id)),
    );

    return data.filter((row) =>
      searchable.some((c) => {
        const v = c.value!(row);
        return v !== null && String(v).toLowerCase().includes(term);
      }),
    );
  }, [data, search, columns, searchKeys, serverSide]);

  // ── Sort ───────────────────────────────────────────────────────────────────
  const sorted = React.useMemo(() => {
    if (serverSide || !sort) return filtered;
    const col = columns.find((c) => c.id === sort.id);
    if (!col?.value) return filtered;

    // Copy before sorting: `Array.prototype.sort` mutates, and `filtered` can
    // be the query cache's own array.
    return [...filtered].sort((a, b) => {
      const av = col.value!(a);
      const bv = col.value!(b);

      // Nulls sort last regardless of direction — an empty cell is never the
      // "most" of anything.
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;

      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv), "en-IN", { numeric: true });

      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sort, columns, serverSide]);

  // ── Paginate ───────────────────────────────────────────────────────────────
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = serverSide
    ? sorted
    : sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  // Filtering can shrink the set below the current page.
  React.useEffect(() => {
    setPage(0);
  }, [search, sort]);

  // Jump to whichever page `focusRowId` landed on (sort/filter decide that,
  // not the caller) and flash it, so a just-created row is never left
  // sitting off-screen looking like the create did nothing. `sorted` is a
  // dependency so this retries once the post-create refetch actually lands
  // the row in `data` — the id often arrives a render or two before that.
  const handledFocusId = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusRowId || handledFocusId.current === focusRowId) return;
    const index = sorted.findIndex((row) => getRowId(row) === focusRowId);
    if (index === -1) return;
    handledFocusId.current = focusRowId;
    setPage(Math.floor(index / pageSize));
    setHighlightId(focusRowId);
    const timer = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(timer);
  }, [focusRowId, sorted, getRowId, pageSize]);

  // ── Selection ──────────────────────────────────────────────────────────────
  const pageIds = pageRows.map(getRowId);
  const allOnPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleRow = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedRows = (data ?? []).filter((r) => selected.has(getRowId(r)));

  // ── Sort handler ───────────────────────────────────────────────────────────
  const toggleSort = (id: string) => {
    setSort((prev) => {
      if (prev?.id !== id) return { id, dir: "asc" };
      if (prev.dir === "asc") return { id, dir: "desc" };
      return null; // third click clears, restoring the server's own order
    });
  };

  // ── States ─────────────────────────────────────────────────────────────────

  if (isLoading) {
    return <TableSkeleton rows={8} columns={Math.min(visibleColumns.length, 6)} />;
  }

  if (error) {
    return (
      <div className="rounded-2xl border bg-card elevation-1">
        <EmptyState
          variant="error"
          title="Could not load this data"
          description={error.message}
          action={onRetry ? { label: "Try again", onClick: onRetry } : undefined}
        />
      </div>
    );
  }

  const isFiltered = search.trim().length > 0;
  const showEmpty = sorted.length === 0;

  return (
    <div className={cn("overflow-hidden rounded-2xl border bg-card elevation-1", className)}>
      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        {searchable && (
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1" />

        {/* Selection summary + bulk actions */}
        {selectable && selected.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground" role="status">
              {selected.size} selected
            </span>
            {bulkActions.map((action) => {
              const Icon = action.icon;
              return (
                <Button
                  key={action.label}
                  size="sm"
                  variant={action.destructive ? "destructive" : "secondary"}
                  onClick={() => action.onClick(selectedRows)}
                >
                  {Icon && <Icon className="size-3.5" />}
                  {action.label}
                </Button>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}

        {/* Column picker */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" aria-label="Choose columns">
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Columns</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {columns.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.id}
                checked={!hidden.has(c.id)}
                onCheckedChange={(checked) =>
                  setHidden((prev) => {
                    const next = new Set(prev);
                    if (checked) next.delete(c.id);
                    else next.add(c.id);
                    return next;
                  })
                }
              >
                {c.header}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Export */}
        {canExport && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" aria-label="Export data">
              <Download className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() => exportDelimited(sorted, visibleColumns, exportFileName, "csv")}
            >
              CSV (.csv)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => exportDelimited(sorted, visibleColumns, exportFileName, "xls")}
            >
              Excel (.xls)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        )}
      </div>

      {/* ── Empty ───────────────────────────────────────────────────────── */}
      {showEmpty ? (
        isFiltered ? (
          <EmptyState
            variant="no-results"
            title="No matching results"
            description="No rows match your search. Try a different term."
            secondaryAction={{ label: "Clear search", onClick: () => setSearch("") }}
          />
        ) : (
          (emptyState ?? (
            <EmptyState
              variant="first-run"
              title="Nothing here yet"
              description="Records will appear here once they exist."
            />
          ))
        )
      ) : (
        <>
          {/* ── Table (md and up) ─────────────────────────────────────── */}
          <div className="scroll-x hidden md:block">
            <table className="w-full border-collapse text-sm">
              {caption && <caption className="sr-only">{caption}</caption>}
              <thead className="sticky top-0 z-10 bg-muted/60 backdrop-blur">
                <tr>
                  {selectable && (
                    <th scope="col" className="w-10 px-3 py-2.5">
                      <Checkbox
                        checked={allOnPageSelected}
                        onCheckedChange={toggleAll}
                        aria-label="Select all rows on this page"
                      />
                    </th>
                  )}
                  {visibleColumns.map((c) => {
                    const active = sort?.id === c.id;
                    return (
                      <th
                        key={c.id}
                        scope="col"
                        style={{ width: c.width }}
                        // `aria-sort` is what a screen reader announces; the
                        // icon alone conveys nothing to one.
                        aria-sort={
                          active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"
                        }
                        className={cn(
                          "whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-muted-foreground",
                          c.align === "right" && "text-right",
                          c.align === "center" && "text-center",
                          // "left" (and no setting) must be written out: a heading cell is centred by the browser
                          // unless told otherwise, which left every heading floating away from its column.
                          (c.align === "left" || !c.align) && "text-left",
                        )}
                      >
                        {c.sortable && c.value ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(c.id)}
                            className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {c.header}
                            {active ? (
                              sort!.dir === "asc" ? (
                                <ArrowUp className="size-3" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="size-3" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          c.header
                        )}
                      </th>
                    );
                  })}
                  {rowActions && <th scope="col" className="w-10 px-3 py-2.5" />}
                </tr>
              </thead>

              <tbody>
                {pageRows.map((row) => {
                  const id = getRowId(row);
                  const isSelected = selected.has(id);
                  const isHighlighted = id === highlightId;
                  return (
                    <tr
                      key={id}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={cn(
                        "border-t transition-colors",
                        isHighlighted ? "duration-1000 bg-primary/15" : "duration-[--duration-fast]",
                        !isHighlighted && (isSelected ? "bg-primary/5" : "hover:bg-muted/40"),
                        onRowClick && "cursor-pointer",
                      )}
                    >
                      {selectable && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleRow(id)}
                            aria-label={`Select row ${id}`}
                          />
                        </td>
                      )}
                      {visibleColumns.map((c) => (
                        <td
                          key={c.id}
                          className={cn(
                            "px-3 py-2.5",
                            c.align === "right" && "text-right tabular",
                            c.align === "center" && "text-center",
                          )}
                        >
                          {c.cell(row)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          {rowActions(row)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ── Cards (below md) ──────────────────────────────────────── */}
          <ul className="divide-y md:hidden">
            {pageRows.map((row) => {
              const id = getRowId(row);
              const isHighlighted = id === highlightId;
              const [primary, ...rest] = visibleColumns.filter((c) => !c.hideOnMobile);
              return (
                <li key={id}>
                  <div
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      "flex flex-col gap-2 p-4 transition-colors",
                      isHighlighted ? "duration-1000 bg-primary/15" : "duration-[--duration-fast]",
                      onRowClick && "cursor-pointer active:bg-muted/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 font-medium">
                        {primary?.cell(row)}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {selectable && (
                          <span onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={selected.has(id)}
                              onCheckedChange={() => toggleRow(id)}
                              aria-label={`Select row ${id}`}
                            />
                          </span>
                        )}
                        {rowActions && (
                          <span onClick={(e) => e.stopPropagation()}>{rowActions(row)}</span>
                        )}
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      {rest.map((c) => (
                        <div key={c.id} className="min-w-0">
                          <dt className="text-muted-foreground">{c.header}</dt>
                          <dd className="truncate">{c.cell(row)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* ── Pagination ────────────────────────────────────────────── */}
          {!serverSide && pageCount > 1 && (
            <div className="flex items-center justify-between gap-3 border-t px-3 py-2.5">
              <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                {safePage * pageSize + 1}–
                {Math.min((safePage + 1) * pageSize, sorted.length)} of {sorted.length}
              </p>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </Button>
                <span className="px-2 text-xs tabular text-muted-foreground">
                  {safePage + 1} / {pageCount}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Export ───────────────────────────────────────────────────────────────────

/**
 * CSV / Excel export.
 *
 * The escaping, BOM and download mechanics now live in `lib/export.ts` so the
 * dashboard export buttons can share them — see the note there on why the
 * formula-injection guard and the deferred `revokeObjectURL` matter.
 *
 * The `xls` variant writes a UTF-8 CSV with a `.xls` extension, which Excel
 * opens correctly. It is deliberately NOT a real XLSX file — that needs a zip
 * writer and a ~200 kB dependency shipped to every user to serve a button most
 * never press. If true XLSX is required later it belongs in an Edge Function.
 */
function exportDelimited<T>(
  rows: T[],
  columns: Column<T>[],
  fileName: string,
  format: "csv" | "xls",
): void {
  const exportable: ExportColumn<T>[] = columns
    .filter((c) => c.value)
    .map((c) => ({ header: String(c.header), value: c.value! }));

  exportRows(rows, exportable, fileName, format);
}

/** Convenience cell for a value that may be absent. */
export function Cell({ value }: { value: React.ReactNode }) {
  return value === null || value === undefined || value === "" ? (
    <span className="text-muted-foreground">—</span>
  ) : (
    <>{value}</>
  );
}

export { Check };
