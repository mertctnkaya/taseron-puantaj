import { WorkspaceChatPanel } from '@/components/chat/WorkspaceChatPanel';
import { useWorker } from '@/features/worker/WorkerContext';

export function WorkerChatPage() {
  const { activeWorkspaceId, activeFactory, chatEnabled, chatAutoCloseTime } = useWorker();

  return (
    <WorkspaceChatPanel
      workspaceId={activeWorkspaceId}
      factoryName={activeFactory?.name || 'Aktif fabrika çalışma alanı'}
      chatEnabled={chatEnabled}
      chatAutoCloseTime={chatAutoCloseTime}
      isHrView={false}
    />
  );
}
