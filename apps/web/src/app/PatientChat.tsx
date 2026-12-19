import { useLayoutEffect, useRef, type ComponentType } from 'react';
import type { WebSession, GatewayTransport } from './runtime';

export type Handoff = {
  department_id: string;
  service_id: string;
  doctor_id: string;
  slot_id: string;
  start_at: string;
  price: number;
};
export type WidgetProps = {
  transport: GatewayTransport;
  onHandoff: (card: Handoff) => void;
};
// The chat feature is delivered separately. The manual booking route always works.
const modules = import.meta.glob<{ ChatWidget: ComponentType<WidgetProps> }>(
  '../features/chat/index.ts',
  { eager: true },
);
const widget = Object.values(modules)[0]?.ChatWidget;

export function PatientChat({
  session,
  transport,
  Widget = widget,
  onHandoff,
}: {
  session?: WebSession;
  transport: GatewayTransport;
  Widget?: ComponentType<WidgetProps>;
  onHandoff?: (card: Handoff) => void;
}) {
  if (
    !session?.userId ||
    session.actorType !== 'PATIENT' ||
    !Widget ||
    !onHandoff
  )
    return null;
  return (
    <SessionWidget
      key={JSON.stringify([
        session.userId,
        session.tokenVersion,
        session.sessionRevision,
      ])}
      Widget={Widget}
      transport={transport}
      onHandoff={onHandoff}
    />
  );
}

function SessionWidget({
  Widget,
  transport,
  onHandoff,
}: WidgetProps & { Widget: ComponentType<WidgetProps> }) {
  const alive = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <Widget
      transport={transport}
      onHandoff={(card) => {
        if (alive.current) onHandoff(card);
      }}
    />
  );
}
