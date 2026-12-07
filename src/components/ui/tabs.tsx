"use client"

import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { cn } from "@/lib/utils"
import { pillBox } from "@/lib/motion-math"

const Tabs = TabsPrimitive.Root

/**
 * A pill slides under the active trigger (transform + width/height only). It is measured from the DOM with
 * layout offsets, so it is right in RTL and when the triggers wrap onto several lines, and it re-measures when the
 * list resizes or the active tab changes. Until it has been measured (SSR, first paint) the active trigger paints its own
 * background as before, so nothing is ever unstyled. Pass `indicator={false}` for lists whose triggers draw their own
 * selected look (card-style tabs).
 */
const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { indicator?: boolean; indicatorClassName?: string }
>(({ className, indicator = true, indicatorClassName, children, ...props }, forwardedRef) => {
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const pillRef = React.useRef<HTMLSpanElement | null>(null)
  const [ready, setReady] = React.useState(false)

  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node
      if (typeof forwardedRef === "function") forwardedRef(node)
      else if (forwardedRef) (forwardedRef as React.MutableRefObject<HTMLDivElement | null>).current = node
    },
    [forwardedRef]
  )

  const measure = React.useCallback(() => {
    const list = listRef.current
    const pill = pillRef.current
    if (!list || !pill) return
    const active = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
    if (!active) {
      pill.style.opacity = "0"
      return
    }
    // Layout offsets (not getBoundingClientRect): they ignore the scale of a dialog that is still animating in.
    const box = pillBox(
      { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight },
      { left: 0, top: 0, width: list.offsetWidth, height: list.offsetHeight }
    )
    // First placement jumps (no slide in from the corner); every later one transitions.
    const first = pill.dataset.placed !== "1"
    if (first) pill.style.transition = "none"
    pill.style.opacity = "1"
    pill.style.width = `${box.width}px`
    pill.style.height = `${box.height}px`
    pill.style.transform = `translate(${box.left}px, ${box.top}px)`
    if (first) {
      void pill.offsetWidth
      pill.style.transition = ""
      pill.dataset.placed = "1"
    }
    setReady(true)
  }, [])

  React.useLayoutEffect(() => {
    if (!indicator) return
    measure()
    const list = listRef.current
    if (!list) return
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
    ro?.observe(list)
    const mo = new MutationObserver(measure)
    mo.observe(list, { attributes: true, attributeFilter: ["data-state"], subtree: true, childList: true })
    return () => {
      ro?.disconnect()
      mo.disconnect()
    }
  }, [indicator, measure])

  return (
    <TabsPrimitive.List
      ref={setRefs}
      data-pill={indicator && ready ? "on" : undefined}
      className={cn(
        "group/tabs relative inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground",
        className
      )}
      {...props}
    >
      {indicator && (
        <span
          ref={pillRef}
          aria-hidden
          // Physical left: 0 on purpose: the pill is placed with a measured translate from the list's left edge, in either direction.
          style={{ left: 0 }}
          className={cn(
            "pointer-events-none absolute top-0 rounded-sm bg-background opacity-0 shadow-sm transition-[transform,width,height,opacity] duration-200 ease-[var(--ease-out)]",
            indicatorClassName
          )}
        />
      )}
      {children}
    </TabsPrimitive.List>
  )
})
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm group-data-[pill=on]/tabs:data-[state=active]:bg-transparent group-data-[pill=on]/tabs:data-[state=active]:shadow-none",
      className
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background data-[state=active]:animate-[reveal-up_200ms_var(--ease-out)_backwards] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
