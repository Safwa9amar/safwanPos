"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { useChartMotion } from "@/hooks/use-chart-motion";

import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { VBar } from "@/lib/blink/types/dashboard";

/**
 * Vertical bars (weekday / hour / month distributions). The two best bars use the brand colour,
 * the rest a faded tint, like the app. The plot stays left-to-right in Arabic: time reads that way.
 */
export function VerticalBarChart({ data, title }: { data: VBar[]; title: string }) {
  const chartAnim = useChartMotion();
  return (
    <div dir="ltr" role="img" aria-label={title}>
      <ChartContainer config={{ value: { label: title, color: "hsl(var(--primary))" } }} className="aspect-auto h-64 w-full">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={40} allowDecimals />
          <ChartTooltip cursor={{ fill: "hsl(var(--muted))" }} content={<ChartTooltipContent hideLabel={false} />} />
          <Bar {...chartAnim} dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={44}>
            {data.map((d, i) => (
              <Cell key={`${d.label}-${i}`} fill="hsl(var(--primary))" fillOpacity={d.highlight ? 1 : 0.3} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  );
}
