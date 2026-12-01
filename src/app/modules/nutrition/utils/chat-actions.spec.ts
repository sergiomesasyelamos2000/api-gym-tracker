import { extractChatActions } from './chat-actions';

describe('extractChatActions', () => {
  it('returns plain reply when no actions block is present', () => {
    const result = extractChatActions('Hola, come más proteína.');
    expect(result.reply).toBe('Hola, come más proteína.');
    expect(result.proposedActions).toEqual([]);
  });

  it('parses and strips a valid actions block', () => {
    const content = `Te propongo este snack.

<<<ACTIONS>>>
[{"type":"add_diary_entries","foods":[{"name":"Yogur griego","mealType":"snack","quantity":170,"unit":"gram","calories":150,"proteins":15,"carbs":8,"fats":4,"servingSize":170}]}]
<<<END_ACTIONS>>>`;

    const result = extractChatActions(content);
    expect(result.reply).toBe('Te propongo este snack.');
    expect(result.proposedActions).toEqual([
      {
        type: 'add_diary_entries',
        foods: [
          {
            name: 'Yogur griego',
            mealType: 'snack',
            quantity: 170,
            unit: 'gram',
            calories: 150,
            proteins: 15,
            carbs: 8,
            fats: 4,
            servingSize: 170,
            planDays: 'all',
          },
        ],
      },
    ]);
  });

  it('ignores malformed JSON and keeps the visible reply', () => {
    const content = `Ok
<<<ACTIONS>>>
{not-json}
<<<END_ACTIONS>>>`;
    const result = extractChatActions(content);
    expect(result.reply).toBe('Ok');
    expect(result.proposedActions).toEqual([]);
  });

  it('normalizes planDays and defaults to all', () => {
    const content = `Ok
<<<ACTIONS>>>
[{"type":"add_diary_entries","foods":[{"name":"Arroz","mealType":"lunch","planDays":"training"},{"name":"Huevo","mealType":"snack"}]}]
<<<END_ACTIONS>>>`;
    const result = extractChatActions(content);
    expect(result.proposedActions[0].foods[0].planDays).toBe('training');
    expect(result.proposedActions[0].foods[1].planDays).toBe('all');
  });
});
