import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useProjectStore } from '../store';
import { ProjectState } from '../types';
import { FramingMember, generateFraming } from './framingEngine';
import { CoversBOM, calculateCoversBOM } from './coversCalculator';

/**
 * Selects only the project fields that affect structural framing and memoizes
 * `generateFraming` so unrelated UI changes (selection, view mode, modals) do
 * not recompute thousands of members.
 */
export function useFraming(enabled = true): FramingMember[] {
  const {
    dimensions,
    floors,
    roof,
    wallLayers,
    structuralConfig,
    foundation,
    topCover,
    roofCovers,
  } = useProjectStore(
    useShallow((state) => ({
      dimensions: state.dimensions,
      floors: state.floors,
      roof: state.roof,
      wallLayers: state.wallLayers,
      structuralConfig: state.structuralConfig,
      foundation: state.foundation,
      topCover: state.topCover,
      roofCovers: state.roofCovers,
    }))
  );

  return useMemo(() => {
    if (!enabled) return [];
    return generateFraming({
      dimensions,
      floors,
      roof,
      wallLayers,
      structuralConfig,
      foundation,
      topCover,
      roofCovers,
    } as ProjectState);
  }, [enabled, dimensions, floors, roof, wallLayers, structuralConfig, foundation, topCover, roofCovers]);
}

/**
 * Selects only the project fields that affect sheathing, cladding, insulation,
 * flashing, and gutters and memoizes `calculateCoversBOM`.
 */
export function useCoversBOM(): CoversBOM {
  const {
    dimensions,
    floors,
    roof,
    wallLayers,
    structuralConfig,
    topCover,
    wallCovers,
    roofCovers,
    insulation,
  } = useProjectStore(
    useShallow((state) => ({
      dimensions: state.dimensions,
      floors: state.floors,
      roof: state.roof,
      wallLayers: state.wallLayers,
      structuralConfig: state.structuralConfig,
      topCover: state.topCover,
      wallCovers: state.wallCovers,
      roofCovers: state.roofCovers,
      insulation: state.insulation,
    }))
  );

  return useMemo(
    () =>
      calculateCoversBOM({
        dimensions,
        floors,
        roof,
        wallLayers,
        structuralConfig,
        topCover,
        wallCovers,
        roofCovers,
        insulation,
      } as ProjectState),
    [dimensions, floors, roof, wallLayers, structuralConfig, topCover, wallCovers, roofCovers, insulation]
  );
}
