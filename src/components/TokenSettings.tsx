import { useId, useState, type FormEvent } from 'react';
import type { TokenState } from '../hooks/useToken';
import type { AnlasState } from '../hooks/useAnlas';
import { AnlasDetails } from './AnlasBalance';
import { maskToken, normalizeToken, validateToken, type TokenStorage } from '../lib/token';
import { tutorialUrl, type TutorialSceneId } from '../lib/tutorialLinks';
import { useDialogs } from './Dialogs';

interface Props {
  token: TokenState;
  /** Anlas 残高の表示状態。渡さないときは詳細を出さない。 */
  anlas?: AnlasState;
  notify: (message: string) => void;
  onStartTutorial?: (scene?: TutorialSceneId) => void;
  sectionId?: string;
}

const STORAGE_LABEL: Record<TokenStorage, string> = {
  session: 'このタブだけ（タブを閉じると消える）',
  local: 'このブラウザに保存（次回も使える）',
};

export function TokenSettings({ token, anlas, notify, onStartTutorial, sectionId }: Props) {
  const id = useId();
  const dialogs = useDialogs();
  const [input, setInput] = useState('');
  const [storage, setStorage] = useState<TokenStorage>(token.storage);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    const masked = token.token ? maskToken(token.token) : '';
    const ok = await dialogs.confirm(
      `トークン「${masked}」を削除しますか？削除すると生成ができなくなります。`,
      { okLabel: '削除', danger: true },
    );
    if (!ok) return;
    token.clear();
    notify('トークンを削除しました');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = normalizeToken(input);
    if (!value) return;
    const validationError = validateToken(value);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    const ok = token.save(value, storage);
    setInput('');
    notify(ok ? 'トークンを保存しました' : 'ブラウザに保存できないため、このタブを開いている間だけ使います');
  };

  return (
    <section id={sectionId} className="card settings-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="card-title">
        NovelAI のトークン
      </h2>
      <p className="token-status">
        {token.token ? (
          <>
            <span className="lozenge lozenge-success">設定済み</span>
            <code>{maskToken(token.token)}</code>
            <span className="token-storage-note">（{STORAGE_LABEL[token.storage]}）</span>
            <button
              type="button"
              className="btn btn-small btn-danger"
              onClick={() => void handleDelete()}
            >
              削除
            </button>
          </>
        ) : (
          <span className="lozenge">未設定</span>
        )}
      </p>

      <form className="token-form" onSubmit={submit}>
        <label className="field" htmlFor={`${id}-token`}>
          <span>{token.token ? '新しいトークンに置き換える' : 'トークン'}</span>
          <input
            id={`${id}-token`}
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="pst-…"
            value={input}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setInput(e.target.value);
              setError(null);
            }}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <fieldset className="radio-group">
          <legend>保存先</legend>
          {(['session', 'local'] as const).map((kind) => (
            <label key={kind} className="radio">
              <input
                type="radio"
                name={`${id}-storage`}
                value={kind}
                checked={storage === kind}
                onChange={() => setStorage(kind)}
              />
              {STORAGE_LABEL[kind]}
            </label>
          ))}
        </fieldset>
        {/* 保存ボタンは入力が空の間は押せない。理由をボタンのそばに表示する */}
        {!normalizeToken(input) && (
          <p className="hint" id={`${id}-save-hint`} role="note">
            トークンを入力すると「保存」が押せるようになります
          </p>
        )}
        <div className="form-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!normalizeToken(input)}
            aria-describedby={!normalizeToken(input) ? `${id}-save-hint` : undefined}
          >
            保存
          </button>
          <a
            href={tutorialUrl({ scene: 'issue-token', from: 'token-settings' })}
            target="_blank"
            rel="noopener noreferrer"
            className="btn"
            onClick={
              onStartTutorial
                ? (e) => {
                    e.preventDefault();
                    onStartTutorial('issue-token');
                  }
                : undefined
            }
          >
            APIトークンの発行方法を見る
          </a>
        </div>
      </form>
      <p className="hint">
        NovelAI のアカウント設定にある「Get Persistent API Token」で発行したトークンを使います。
        トークンは NovelAI への通信のヘッダーにだけ使い、このサイトのサーバーには送りません。
        共用の端末では「このタブだけ」を選んでください。
      </p>
      {anlas && <AnlasDetails anlas={anlas} />}
    </section>
  );
}
