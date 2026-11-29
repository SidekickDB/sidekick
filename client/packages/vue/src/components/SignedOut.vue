<script setup lang="ts">
import type { SidekickSchemaDef } from '@sidekickdb/core';
import type { SidekickVueDatabase } from '../SidekickVueDatabase.js';

const props = defineProps<{
  db: SidekickVueDatabase<SidekickSchemaDef<any, any, any>, boolean>;
}>();

const { isLoading, error, user } = props.db.useAuth();
</script>

<template>
  <slot v-if="!isLoading && !error && !user" />
</template>
