// Typing to find a budget category.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findItems, lately, pickable } from '../src/lib/budget.ts'

const g = (id, name, position, income = false) => ({ id, name, position, income }), i = (name, group_id, position, x = {}) => ({ id: name, name, group_id, position, hidden: false, ...x })
const rows = {
  budget_groups: [g('f', 'Food', 1), g('p', 'Paychecks', 0, true), g('h', 'Home & Yard', 2), g('c', 'Car', 3)],
  budget_items: [i('Restaurants', 'f', 1), i('Groceries', 'f', 0), i('Salary', 'p', 0), i('Kids’ Café', 'f', 2), i('Yard work', 'h', 0), i('Gas', 'c', 0), i('Car insurance', 'c', 1), i('Natural gas', 'h', 1), i('Old one', 'h', 2, { hidden: true })],
  transactions: [['Gas', '2027-01-01'], ['Groceries', '2027-01-03'], ['Gas', '2027-01-05'], [null, '2027-01-09'], ['Salary', '2027-01-08']].map(([item_id, date]) => ({ item_id, date })),
}
const all = pickable(rows), find = (t, from = all) => findItems(rows, from, t).map((x) => x.name)

test('the list follows the budget’s order and leaves hidden ones out', () => {
  assert.deepEqual(all.map((x) => x.name), ['Salary', 'Groceries', 'Restaurants', 'Kids’ Café', 'Yard work', 'Natural gas', 'Gas', 'Car insurance'])
  assert.ok(pickable(rows, undefined, 'Old one').some((x) => x.name === 'Old one')); assert.ok(!pickable(rows, false).some((x) => x.name === 'Salary'))
})
test('the likeliest match comes first', () => {
  assert.deepEqual(find('gas'), ['Gas', 'Natural gas']); assert.deepEqual(find(' GRO '), ['Groceries']); assert.deepEqual(find('ins car'), ['Car insurance'])
  assert.deepEqual(find('car'), ['Car insurance', 'Gas']); assert.deepEqual(find('food'), ['Groceries', 'Restaurants', 'Kids’ Café']); assert.deepEqual(find('kids cafe'), ['Kids’ Café'])
  assert.deepEqual(find('rant'), ['Restaurants']); assert.deepEqual(find('zzz'), []); assert.deepEqual(find('  '), [])
})
test('ones used lately are offered first, newest first', () => {
  assert.deepEqual(lately(rows, all).map((x) => x.name), ['Salary', 'Gas', 'Groceries']); assert.deepEqual(lately(rows, pickable(rows, false), 1).map((x) => x.name), ['Gas'])
})
