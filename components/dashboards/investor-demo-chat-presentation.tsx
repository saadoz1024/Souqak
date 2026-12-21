import styles from "./investor-demo-chat-presentation.module.css";

export type InvestorDemoChatAvatarProps = {
  kind: "participant" | "brand" | "initial";
  initial?: string;
  /** Trusted local artwork supplied by the demo integrator. */
  artwork?: string;
};

export function InvestorDemoChatAvatar({ kind, initial, artwork }: InvestorDemoChatAvatarProps) {
  const source = kind === "initial" ? undefined : artwork;

  return (
    <span className={styles.avatar} data-kind={source ? kind : initial ? "initial" : undefined} aria-hidden="true">
      {source ? <img className={styles.artwork} src={source} alt="" draggable={false} /> : initial}
    </span>
  );
}

export const investorDemoChatSourceClasses = {
  layout: styles.layout,
  messagePane: styles.messagePane,
  conversationList: styles.conversationList,
  search: styles.search,
  tabs: styles.tabs,
  tab: styles.tab,
  tabCount: styles.tabCount,
  composer: styles.composer,
  composerField: styles.composerField,
};
