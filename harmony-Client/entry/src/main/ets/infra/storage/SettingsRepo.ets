export interface MailAccountConfig {
  id: string;
  label: string;
  isSandbox: boolean;
}

// 轻量设置与偏好存储（后续可替换为分布式数据）
export class SettingsRepo {
  private accounts: MailAccountConfig[] = [
    { id: 'default', label: '默认邮箱', isSandbox: false }
  ];

  listAccounts(): MailAccountConfig[] {
    return this.accounts;
  }

  addAccount(account: MailAccountConfig) {
    this.accounts.push(account);
  }
}
