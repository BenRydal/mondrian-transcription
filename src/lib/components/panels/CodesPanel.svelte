<script lang="ts">
  import type { CodeDef } from '$lib/codes/codes'
  import { heldCodes } from '$lib/stores/codeRecorder'
  import { drawingConfig } from '$lib/stores/drawingConfig'

  function setCodeDef(slot: number, patch: Partial<CodeDef>) {
    drawingConfig.update((c) => ({
      ...c,
      codeDefs: c.codeDefs.map((def, i) => (i === slot ? { ...def, ...patch } : def)),
    }))
  }
</script>

<div class="flex flex-col gap-4 px-3 py-4">
  <p class="text-xs text-base-content/60">
    Hold 1–6 while recording to code that stretch of the current path. Hold several at once to
    overlap codes. Each path exports with its own code file.
  </p>
  <ul class="flex flex-col gap-1" aria-label="Codes">
    {#each $drawingConfig.codeDefs as def, slot (slot)}
      {@const isHeld = $heldCodes.has(slot)}
      <li
        class="flex items-center gap-2 rounded px-2 py-1 transition-colors"
        class:bg-base-200={isHeld}
      >
        <kbd class="kbd kbd-sm w-7 shrink-0" class:kbd-held={isHeld}>{slot + 1}</kbd>
        <input
          type="color"
          class="w-7 h-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          value={def.color}
          aria-label="Color for code {slot + 1}"
          oninput={(e) => setCodeDef(slot, { color: e.currentTarget.value })}
        />
        <input
          type="text"
          class="input input-bordered input-sm w-full"
          value={def.name}
          placeholder="Code {slot + 1}"
          aria-label="Name for code {slot + 1}"
          onchange={(e) => setCodeDef(slot, { name: e.currentTarget.value })}
        />
      </li>
    {/each}
  </ul>
</div>

<style>
  .kbd-held {
    background-color: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
