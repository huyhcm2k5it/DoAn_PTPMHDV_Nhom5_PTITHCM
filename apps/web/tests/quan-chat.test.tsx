import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  PatientChat,
  type WidgetProps,
  type Handoff,
} from '../src/app/PatientChat';

it('isolates the widget and ignores callbacks after switching account or logout', () => {
  const session = {
    userId: 'a',
    actorType: 'PATIENT' as const,
    capabilities: [],
  };
  const callbacks: WidgetProps['onHandoff'][] = [];
  function Widget(props: WidgetProps) {
    callbacks.push(props.onHandoff);
    return <div>chat</div>;
  }
  const props = { Widget, transport: vi.fn(), onHandoff: vi.fn() };
  const view = render(
    <PatientChat {...props} session={{ ...session, actorType: 'DOCTOR' }} />,
  );
  expect(callbacks).toHaveLength(0);
  view.rerender(<PatientChat {...props} session={session} />);
  view.rerender(
    <PatientChat {...props} session={{ ...session, userId: 'b' }} />,
  );
  const card = {} as Handoff;
  callbacks[0](card);
  expect(props.onHandoff).not.toHaveBeenCalled();
  callbacks[1](card);
  expect(props.onHandoff).toHaveBeenCalledTimes(1);
  view.rerender(<PatientChat {...props} />);
  callbacks[1](card);
  expect(props.onHandoff).toHaveBeenCalledTimes(1);
});
