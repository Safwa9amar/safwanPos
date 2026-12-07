import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/** Pre-formatted cells: `rows[i][j]` sits under `columns[j]`. */
export function DataTable({
  columns,
  rows,
  empty,
}: {
  columns: { label: string; align: "left" | "right" }[];
  rows: string[][];
  empty: string;
}) {
  if (rows.length === 0) return <p className="empty-text py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((c, i) => (
            <TableHead key={i} className={cn(c.align === "right" ? "text-end" : "text-start")}>
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => (
          <TableRow key={i}>
            {row.map((cell, j) => (
              <TableCell key={j} className={cn("tabular-nums", columns[j]?.align === "right" ? "text-end" : "text-start")} dir="auto">
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
