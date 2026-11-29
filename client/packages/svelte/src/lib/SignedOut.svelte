<script lang="ts">
  import type { SidekickSchemaDef } from '@sidekickdb/core';
  import type { SidekickSvelteDatabase } from './SidekickSvelteDatabase.svelte.js';
  import type { Snippet } from 'svelte';

  let { db, children }: {
    db: SidekickSvelteDatabase<SidekickSchemaDef<any, any, any>>;
    children: Snippet;
  } = $props();

  // svelte-ignore state_referenced_locally
  const auth = db.useAuth();
</script>

{#if !auth.isLoading && !auth.error && !auth.user}
  {@render children()}
{/if}
