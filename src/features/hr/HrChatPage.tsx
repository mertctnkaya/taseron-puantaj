import { WorkspaceChatPanel } from '@/components/chat/WorkspaceChatPanel';
import { useHr } from '@/features/hr/HrContext';

export function HrChatPage() {
  const {
    activeWorkspaceId,
    activeFactory,
    activeWorkspaceLink,
    canManageConfig,
    updateWorkspaceChatSettings,
  } = useHr();

  return (
    <WorkspaceChatPanel
      workspaceId={activeWorkspaceId}
      factoryName={activeFactory?.name || 'Aktif Fabrika'}
      chatEnabled={activeWorkspaceLink?.chat_enabled ?? true}
      chatAutoCloseTime={activeWorkspaceLink?.chat_auto_close_time ?? null}
      isHrView
      canModerate={canManageConfig}
      onUpdateChatSettings={updateWorkspaceChatSettings}
    />
  );
}
