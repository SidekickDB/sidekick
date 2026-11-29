import { ComponentType } from 'react';
import SidekickTodos from '@/lib/recipes/todos';
import SidekickAuth from '@/lib/recipes/auth';
import SidekickCursors from '@/lib/recipes/cursors';
import SidekickCustomCursors from '@/lib/recipes/custom-cursors';
import SidekickTopics from '@/lib/recipes/reactions';
import SidekickTypingIndicator from '@/lib/recipes/typing-indicator';
import SidekickAvatarStack from '@/lib/recipes/avatar-stack';
import SidekickMergeTileGame from '@/lib/recipes/merge-tile-game';

export const recipeComponents: Record<string, ComponentType> = {
  todos: SidekickTodos,
  auth: SidekickAuth,
  cursors: SidekickCursors,
  'custom-cursors': SidekickCustomCursors,
  reactions: SidekickTopics,
  'typing-indicator': SidekickTypingIndicator,
  'avatar-stack': SidekickAvatarStack,
  'merge-tile-game': SidekickMergeTileGame,
};
