"use client";

import { createContext, useContext } from "react";

export interface SearchPaletteApi {
  open: () => void;
}

export const SearchPaletteContext = createContext<SearchPaletteApi>({ open: () => {} });

/** Opens the global search palette (the sidebar pill and the mobile header icon use it). */
export const useSearchPalette = () => useContext(SearchPaletteContext);
