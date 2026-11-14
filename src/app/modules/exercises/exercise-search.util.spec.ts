import {
  expandEquipmentSearchLabels,
  expandMuscleSearchLabels,
  normalizeSearchLabel,
  scoreExercisePopularity,
  splitCommaLabels,
} from './exercise-search.util';

describe('exercise-search.util', () => {
  it('normalizes accents and case', () => {
    expect(normalizeSearchLabel('  Bíceps ')).toBe('biceps');
  });

  it('splits comma labels', () => {
    expect(splitCommaLabels('Pecho, Espalda,')).toEqual(['Pecho', 'Espalda']);
  });

  it('expands Pecho to pectorales/chest aliases', () => {
    expect(expandMuscleSearchLabels(['Pecho'])).toEqual(
      expect.arrayContaining(['pecho', 'pectorales', 'chest']),
    );
  });

  it('expands Cable to polea aliases', () => {
    expect(expandEquipmentSearchLabels(['Cable'])).toEqual(
      expect.arrayContaining(['cable', 'polea']),
    );
  });

  it('ranks classic gym lifts above obscure variants', () => {
    const bench = scoreExercisePopularity('Press de banca con barra');
    const squat = scoreExercisePopularity('Sentadilla trasera');
    const assistedDip = scoreExercisePopularity(
      'Assisted chest dip (kneeling)',
    );
    const bandShrug = scoreExercisePopularity('Band shrug');
    const archer = scoreExercisePopularity('Archer pull up');

    expect(bench).toBeGreaterThan(assistedDip);
    expect(squat).toBeGreaterThan(bandShrug);
    expect(bench).toBeGreaterThan(archer);
    expect(scoreExercisePopularity('Ejercicio inventado xyz')).toBe(0);
  });
});
