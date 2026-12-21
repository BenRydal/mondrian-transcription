<script lang="ts">
  import { heldCodes } from '$lib/stores/codeRecorder'
  import { drawingConfig } from '$lib/stores/drawingConfig'
  import { drawingState, waitingPoint } from '$lib/stores/drawingState'
  import { codeName } from '$lib/codes/codes'

  const slots = $derived([...$heldCodes].sort((a, b) => a - b))
  const isWaiting = $derived($drawingState.shouldTrackMouse && $waitingPoint !== null)
  const isRecording = $derived($drawingState.shouldTrackMouse && !isWaiting)
</script>

{#if slots.length > 0}
  <div
    class="absolute bottom-20 left-4 flex flex-col items-start gap-1 pointer-events-none"
    role="status"
    aria-live="polite"
    data-ui-element
  >
    {#each slots as slot (slot)}
      {@const def = $drawingConfig.codeDefs[slot]}
      <div
        class="badge badge-lg gap-2 shadow-md border-0 bg-base-100 {isRecording
          ? ''
          : 'opacity-60'}"
      >
        <span class="w-3 h-3 rounded-full" style="background-color: {def?.color}"></span>
        <kbd class="kbd kbd-xs">{slot + 1}</kbd>
        <span class="text-sm">{codeName($drawingConfig.codeDefs, slot)}</span>
      </div>
    {/each}
    {#if !isRecording}
      <span class="text-xs bg-base-100/80 rounded px-1"
        >{isWaiting
          ? 'Already recorded — nothing coded yet'
          : 'Not recording — nothing coded'}</span
      >
    {/if}
  </div>
{/if}
