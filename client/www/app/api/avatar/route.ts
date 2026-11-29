// Handy endpoint to generate cute avatar images based on random strings.
// The Auth demo of components/new-landing/BatteriesForAI.tsx uses them.
import { toFacehashHandler } from 'facehash/next';

export const { GET } = toFacehashHandler();
