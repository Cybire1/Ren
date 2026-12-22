'use client'

import { createContext, useContext } from 'react'

/**
 * The pictures people chose, by lowercased address: yours, and the ones your contacts' links
 * carried. Everyone else gets their Gummy. Kept apart from provider.tsx so ui.tsx can read it
 * without importing the provider.
 */
export const PicturesContext = createContext<ReadonlyMap<string, string>>(new Map())

export const usePictures = () => useContext(PicturesContext)
