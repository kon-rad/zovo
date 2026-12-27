import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Delivery } from '../src/routes/board/Board.js';
import type { BoardCardDetail } from '../src/routes/board/api.js';

it('separates verified delivery from the current run’s outcome', () => {
  const detail = {
    card: { contract: { evidence: { delivery: { kind: 'draft' }, metric: {
      definition: 'First entries', direction: 'atLeast', baseline: 20, target: 30, source: 'Synthetic',
      start: '2020-01-01', end: '2020-01-08',
    } } } }, runs: [{ id: 2 }], events: [
      {kind:'evidence-outcome',payload:{run:'1',outcome:'hit'}},
      {kind:'evidence-delivery',payload:{run:'2',status:'verified',sha:'abc'}},
    ],
  } as unknown as BoardCardDetail;
  const view = render(<Delivery detail={detail} />);
  expect(screen.getByText('Delivery · verified')).toBeTruthy();
  expect(screen.getByText('Outcome · pending')).toBeTruthy();
  detail.events.push({id:3,card_id:'a',kind:'evidence-outcome',actor:null,at:'',payload:{run:'2',outcome:'miss',value:25,sampleSize:100}});
  view.rerender(<Delivery detail={detail} />);
  expect(screen.getByText('Outcome · miss')).toBeTruthy();
  expect(screen.getByText('Measured 25 · sample size 100')).toBeTruthy();
});
