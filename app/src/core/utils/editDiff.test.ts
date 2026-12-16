import { describe, expect, it } from 'vitest';
import { DEFAULT_EDIT, VELUM_EDIT_SCHEMA_VERSION, type VelumEditDocument } from '../types/edit';
import {
  HistoryStack,
  cloneEdit,
  createDefaultEdit,
  getModifiedKeys,
  isEditModified,
  parseVelumRecipe,
  resetSection,
  serializeVelumRecipe,
} from './editDiff';

describe('editDiff helpers', () => {
  it('createDefaultEdit produces an isolated deep copy of DEFAULT_EDIT', () => {
    const a = createDefaultEdit();
    const b = createDefaultEdit();

    expect(a).toEqual(DEFAULT_EDIT);
    expect(a).not.toBe(DEFAULT_EDIT);
    expect(a).not.toBe(b);

    a.geometry.crop.x = 0.2;
    a.adjust.exposure = 25;
    a.effects.grain.amount = 40;
    a.finish.dateStamp.enabled = true;

    expect(b.geometry.crop.x).toBe(0);
    expect(b.adjust.exposure).toBe(0);
    expect(b.effects.grain.amount).toBe(0);
    expect(b.finish.dateStamp.enabled).toBe(false);
    expect(DEFAULT_EDIT.adjust.exposure).toBe(0);
  });

  it('cloneEdit deeply clones nested optional extensions and text overlays', () => {
    const source = createDefaultEdit();
    source.adjust.extensions = {
      curves: {
        master: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.6 },
          { x: 1, y: 1 },
        ],
      },
      colorBalance: {
        shadows: { r: 5, g: -3, b: 10 },
      },
    };
    source.finish.text = {
      content: 'Lisboa 2026',
      font: 'editorial-serif',
      color: 'white',
      align: 'center',
      size: 0.05,
      x: 0.5,
      y: 0.85,
    };

    const copy = cloneEdit(source);
    copy.adjust.extensions!.curves!.master![1].y = 0.9;
    copy.adjust.extensions!.colorBalance!.shadows!.r = 99;
    copy.finish.text!.content = 'Changed';

    expect(source.adjust.extensions.curves?.master?.[1].y).toBe(0.6);
    expect(source.adjust.extensions.colorBalance?.shadows?.r).toBe(5);
    expect(source.finish.text.content).toBe('Lisboa 2026');
  });

  it('isEditModified and getModifiedKeys report zero modifications on neutral defaults', () => {
    const edit = createDefaultEdit();
    expect(isEditModified(edit)).toBe(false);

    const summary = getModifiedKeys(edit);
    expect(summary.tools).toEqual([]);
    expect(summary.tabs).toEqual([]);
    expect(summary.byTab).toEqual({
      filters: [],
      adjust: [],
      effects: [],
      finish: [],
    });
  });

  it('ignores non-visual inert combinations (zero-intensity filter/grain/halation/overlays)', () => {
    const edit = createDefaultEdit();
    edit.filter = { id: 'velum-warm-01', intensity: 0 };
    edit.effects.grain = { amount: 0, size: 'coarse', color: true };
    edit.effects.halation = { amount: 0, radius: 0.9 };
    edit.effects.lightLeak = { id: 'leak-amber-01', intensity: 0, rotation90: 90 };
    edit.effects.texture = { id: 'dust-01', intensity: 0, rotation90: 180 };
    edit.finish.text = {
      content: '   ',
      font: 'neutral-sans',
      color: 'white',
      align: 'left',
      size: 0.04,
      x: 0.1,
      y: 0.1,
    };

    expect(isEditModified(edit)).toBe(false);
    expect(getModifiedKeys(edit).tabs).toEqual([]);
  });

  it('getModifiedKeys accurately maps modified controls across all 4 tabs for 6px neon dots', () => {
    const edit = createDefaultEdit();
    edit.filter = { id: 'velum-mono-02', intensity: 0.8 };
    edit.adjust.exposure = 15;
    edit.adjust.temperature = -12;
    edit.geometry.rotation90 = 90;
    edit.effects.grain.amount = 35;
    edit.effects.mist = 22;
    edit.effects.fade = 15;
    edit.effects.aberration = 18;
    edit.finish.frame = { id: 'film', margin: 20, rotation90: 0 };
    edit.finish.dateStamp.enabled = true;

    expect(isEditModified(edit)).toBe(true);

    const result = getModifiedKeys(edit);
    expect(result.tabs).toEqual(['filters', 'adjust', 'effects', 'finish']);
    expect(result.byTab.filters).toEqual(['filter']);
    expect(result.byTab.adjust).toEqual(['exposure', 'warmth', 'temperature', 'crop']);
    expect(result.byTab.effects).toEqual(['grain', 'mist', 'fade', 'aberration']);
    expect(result.byTab.finish).toEqual(['frame', 'dateStamp']);
  });

  it('detects H3 modular adjust extensions (curves and colorBalance)', () => {
    const edit = createDefaultEdit();
    edit.adjust.extensions = {
      curves: {
        master: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.65 },
          { x: 1, y: 1 },
        ],
      },
      colorBalance: {
        highlights: { r: 8, g: 0, b: -4 },
      },
    };

    const result = getModifiedKeys(edit);
    expect(result.byTab.adjust).toContain('curves');
    expect(result.byTab.adjust).toContain('colorBalance');
    expect(result.tabs).toEqual(['adjust']);
  });

  it('resetSection resets only the targeted section without mutating input', () => {
    const edit = createDefaultEdit();
    edit.filter = { id: 'velum-warm-01', intensity: 0.6 };
    edit.adjust.contrast = 22;
    edit.geometry.flipH = true;
    edit.effects.blur = 14;
    edit.finish.dateStamp.enabled = true;

    const afterEffectsReset = resetSection(edit, 'effects');
    expect(afterEffectsReset.effects.blur).toBe(0);
    expect(afterEffectsReset.filter.id).toBe('velum-warm-01');
    expect(afterEffectsReset.adjust.contrast).toBe(22);
    expect(afterEffectsReset.geometry.flipH).toBe(true);
    expect(afterEffectsReset.finish.dateStamp.enabled).toBe(true);
    // Original unchanged
    expect(edit.effects.blur).toBe(14);

    const afterFiltersReset = resetSection(edit, 'filters');
    expect(afterFiltersReset.filter).toEqual(DEFAULT_EDIT.filter);

    const afterAllReset = resetSection(edit, 'all');
    expect(isEditModified(afterAllReset)).toBe(false);
  });
});

describe('serializeVelumRecipe & parseVelumRecipe', () => {
  it('round-trips a populated edit document cleanly', () => {
    const edit = createDefaultEdit();
    edit.filter = { id: 'velum-gold-01', intensity: 0.72 };
    edit.adjust.exposure = 10;
    edit.adjust.vignette = -25;
    edit.effects.mist = 40;
    edit.effects.fade = 18;
    edit.effects.grain = { amount: 28, size: 'fine', color: true };
    edit.finish.frame = { id: 'instant', margin: 35, rotation90: 0 };

    const json = serializeVelumRecipe(edit, {
      name: 'Afternoon Port',
      createdAt: '2026-12-15T18:00:00.000Z',
    });

    const parsed = parseVelumRecipe(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.recipe.format).toBe('velum-recipe');
      expect(parsed.recipe.schemaVersion).toBe(VELUM_EDIT_SCHEMA_VERSION);
      expect(parsed.recipe.name).toBe('Afternoon Port');
      expect(parsed.recipe.createdAt).toBe('2026-12-15T18:00:00.000Z');
      expect(parsed.recipe.edit).toEqual(edit);
    }

    // Legacy v1 recipe omitting optional mist & fade must still validate cleanly.
    const legacyParsed = JSON.parse(json) as {
      format: string;
      schemaVersion: number;
      name: string;
      createdAt: string;
      edit: { effects: Record<string, unknown> };
    };
    delete legacyParsed.edit.effects.mist;
    delete legacyParsed.edit.effects.fade;
    const migrated = parseVelumRecipe(JSON.stringify(legacyParsed));
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.recipe.edit.effects.mist).toBe(0);
      expect(migrated.recipe.edit.effects.fade).toBe(0);
    }
  });

  it('rejects invalid JSON, wrong format header, and unsupported schemaVersion', () => {
    const badJson = parseVelumRecipe('{ not json');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) expect(badJson.error.code).toBe('INVALID_JSON');

    const badFormat = parseVelumRecipe(
      JSON.stringify({
        format: 'other-app',
        schemaVersion: 1,
        name: 'X',
        createdAt: '2026-12-15T00:00:00.000Z',
        edit: createDefaultEdit(),
      }),
    );
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.error.code).toBe('INVALID_FORMAT');

    const futureVersion = parseVelumRecipe(
      JSON.stringify({
        format: 'velum-recipe',
        schemaVersion: 99,
        name: 'Future',
        createdAt: '2026-12-15T00:00:00.000Z',
        edit: createDefaultEdit(),
      }),
    );
    expect(futureVersion.ok).toBe(false);
    if (!futureVersion.ok) expect(futureVersion.error.code).toBe('UNSUPPORTED_VERSION');
  });

  it('rejects out-of-range adjustment values and invalid crop rectangles', () => {
    const outOfRange = createDefaultEdit();
    outOfRange.adjust.exposure = 250;
    const res1 = parseVelumRecipe(serializeVelumRecipe(outOfRange));
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.error.code).toBe('INVALID_FIELD');
      expect(res1.error.path).toBe('edit.adjust.exposure');
    }

    const badCrop = createDefaultEdit();
    badCrop.geometry.crop = { x: 0.7, y: 0, w: 0.5, h: 1 };
    const res2 = parseVelumRecipe(serializeVelumRecipe(badCrop));
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error.code).toBe('INVALID_FIELD');
      expect(res2.error.path).toBe('edit.geometry.crop');
    }
  });
});

describe('HistoryStack<T>', () => {
  it('supports push, undo, redo, branch truncation, and snapshot isolation', () => {
    const initial = createDefaultEdit();
    const stack = new HistoryStack<VelumEditDocument>(initial, { clone: cloneEdit });

    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
    expect(stack.undo()).toBeNull();
    expect(stack.redo()).toBeNull();

    const step1 = createDefaultEdit();
    step1.adjust.exposure = 10;
    stack.push(step1);

    // Mutate external object after push — history must remain isolated.
    step1.adjust.exposure = 999;
    expect(stack.current.adjust.exposure).toBe(10);

    const step2 = createDefaultEdit();
    step2.adjust.exposure = 20;
    stack.push(step2);

    expect(stack.canUndo).toBe(true);
    expect(stack.undoCount).toBe(2);

    const undone1 = stack.undo();
    expect(undone1?.adjust.exposure).toBe(10);
    expect(stack.canRedo).toBe(true);

    const redone = stack.redo();
    expect(redone?.adjust.exposure).toBe(20);
    expect(stack.canRedo).toBe(false);

    // Undo once then push a new branch: redo stack must clear.
    stack.undo();
    const branch = createDefaultEdit();
    branch.adjust.contrast = 30;
    stack.push(branch);
    expect(stack.canRedo).toBe(false);
    expect(stack.current.adjust.contrast).toBe(30);
  });

  it('enforces the default max depth of 50 undo steps', () => {
    const stack = new HistoryStack<number>(0);
    expect(stack.maxDepth).toBe(50);

    for (let i = 1; i <= 75; i++) {
      stack.push(i);
    }

    expect(stack.current).toBe(75);
    expect(stack.undoCount).toBe(50);

    let steps = 0;
    let earliest = stack.current;
    while (stack.canUndo) {
      const value = stack.undo();
      if (value !== null) {
        earliest = value;
      }
      steps += 1;
    }

    expect(steps).toBe(50);
    expect(earliest).toBe(25);
  });
});
