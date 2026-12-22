import { createContext, useContext } from 'react'

/**
 * The pictures people chose, by lowercased address: yours, and the ones your contacts' links
 * carried (@kova/monad avatar.ts). Everyone else gets their Gummy. The wallet provides it
 * (lib/wallet.tsx); ui/art.tsx's Avatar reads it.
 */
export const PicturesContext = createContext<ReadonlyMap<string, string>>(new Map())

export const usePictures = () => useContext(PicturesContext)
