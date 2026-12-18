import { routeLink, translate, type Route } from './mode';
import { Icon } from './ui';

function Illustration({ request }: { request: boolean }) {
  return (
    <svg className="network-art" aria-hidden="true" viewBox="0 0 500 440" fill="none">
      <defs>
        <radialGradient id="halo">
          <stop stopColor="#ff6230" stopOpacity=".2" />
          <stop offset="1" stopColor="#ff6230" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="metal" x2=".8" y2="1">
          <stop stopColor="#ffdb98" />
          <stop offset=".48" stopColor="#ff874e" />
          <stop offset="1" stopColor="#e74114" />
        </linearGradient>
        <linearGradient id="edge" x2="1" y2=".3">
          <stop stopColor="#79311c" />
          <stop offset=".46" stopColor="#ff9e57" />
          <stop offset="1" stopColor="#a93610" />
        </linearGradient>
        <pattern id="mesh" width="64" height="32" patternUnits="userSpaceOnUse">
          <path d="m0 0 64 32M0 32 64 0" stroke="currentColor" strokeOpacity=".09" strokeWidth=".8" />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".36" stopColor="white" />
          <stop offset="1" stopColor="black" />
        </radialGradient>
        <mask id="blur">
          <ellipse cx="250" cy="275" rx="250" ry="161" fill="url(#fade)" />
        </mask>
      </defs>
      <ellipse cx="245" cy="192" rx="225" ry="214" fill="url(#halo)" />
      <path d="M0 0h500v440H0z" fill="url(#mesh)" mask="url(#blur)" />
      {[35, 17, 0].map((y, i) => (
        <g
          key={y}
          transform={'translate(0 ' + y + ')'}
          stroke={i === 2 ? '#fe8654' : '#9f7966'}
          strokeWidth="1.2"
        >
          <path d="m98 257 152 76 152-76v12l-152 76-152-76z" fill="#252127" />
          <path d="m98 257 152-76 152 76-152 76z" fill="#241d1d" />
          <path d="M250 333v12" />
        </g>
      ))}
      <path
        d="m123 257 127-63.5L377 257l-127 64z"
        stroke="#ec7447"
        strokeOpacity=".52"
        strokeDasharray="4 5"
      />
      <ellipse cx="250" cy="254" rx="79" ry="24" fill="#ff672e" opacity=".12" />
      <path d="m178 255 72-35 72 35-72 35z" fill="#130f11" stroke="#ffac70" />
      <g className="floating">
        {request ? (
          <g transform="translate(244 152) rotate(-12) skewY(9)">
            <path
              d="M-68-88H68V90L51 80 34 90 17 80 0 90-17 80-34 90-51 80-68 90Z"
              fill="url(#metal)"
              stroke="#ffcc8a"
              strokeWidth="3"
            />
            <path
              d="M-42-55h41m-41 29h83M-42-7h83m-83 19h58m-58 32h83"
              stroke="#61240d"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g transform="translate(243 148) rotate(-15) skewY(4)">
            <ellipse cx="13" rx="81" ry="95" fill="url(#edge)" stroke="#fc8a50" />
            <ellipse rx="81" ry="95" fill="url(#metal)" stroke="#ffce98" strokeWidth="2" />
            <ellipse rx="70" ry="83" stroke="#9d3811" strokeWidth="1.5" />
            <ellipse rx="66" ry="79" stroke="#ffe0a1" strokeOpacity=".65" />
            <g
              transform="translate(-41 -47) scale(3.4 3.95)"
              stroke="#72290c"
              strokeWidth="2.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d="M8 5h6c4 0 5.7 4 2 6 5 1 4.7 7-1.5 7H8M9 5v13m2-16v3m3-3v3m-3 13v3m3-3v3M9 11h6M6.5 5H8M6.5 18H8" />
            </g>
          </g>
        )}
      </g>
      <path
        d="M101 139h28m-14-14v28m234-73h20m-10-10v20m19 98h11m-5-5v11"
        stroke="#ff925d"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

import { Merchant } from './Merchant';
import { NetworkOrder } from './NetworkOrder';
import { selectProfile } from './networks';
export function Testnet({ route }: { route: Route }) {
  const profile = selectProfile(route.network);
  const t = translate(route.lang),
    request = route.view === 'request';
  if (import.meta.env.MODE === 'testnet3' && profile.network === 'Testnet3' && !request)
    return (
      <main id="main" className="desk-main">
        <Merchant lang={route.lang} />
        <details>
          <summary>{t('手动操作 · 连接 CCC 钱包', 'Manual tools · Connect a CCC wallet')}</summary>
          <NetworkOrder route={route} />
        </details>
      </main>
    );
  return (
    <main id="main" className="network">
      <div className="gallery">
        <Illustration request={request} />
        <section className="content">
          <div className="status-title warning">
            <Icon name="info" size={16} />
            {profile.network === 'Mainnet'
              ? t('主网只读', 'Read-only mainnet')
              : profile.deployment
                ? profile.network
                : t('测试网尚未配置', 'Testnet not configured')}
          </div>
          <h1>
            {request ? t('用 BTC 收款', 'Receive Bitcoin') : t('用 BTC 购买 Spore', 'Buy a Spore with BTC')}
          </h1>
          <p className="lead">
            {request
              ? t(
                  '在 CKB 上发起收款请求。对方支付 BTC 后，凭付款证明结清请求的 CKB 交易就是回执。',
                  'Create a request on CKB. After the payer sends BTC, the CKB transaction that settles the request with proof is your receipt.',
                )
              : t(
                  '直接向卖家支付 BTC。任何人都能提交付款证明，合约会把作品交给订单指定的 CKB 地址。',
                  'Pay the seller directly on Bitcoin. Anyone can submit proof and the contract delivers the artwork to the CKB address in the order.',
                )}
          </p>
          <NetworkOrder key={route.view} route={route} />
          {!profile.deployment && (
            <div className="network-note">
              <Icon name="lock" size={18} />
              <span>
                {import.meta.env.MODE === 'testnet3'
                  ? t(
                      '该网络仅供查询。要创建订单，请切换至 Testnet3。',
                      'Read only. Switch to Testnet3 to create an order.',
                    )
                  : t(
                      '这张网还没有登记 Pay 合约。可查看区块高度，练习请使用模拟订单。',
                      'No Pay deployment is registered on this network. Use Playground to try an order.',
                    )}
              </span>
            </div>
          )}
          {import.meta.env.MODE !== 'testnet3' && (
            <>
              <a className="primary" href={routeLink({ ...route, mode: 'playground' })}>
                {t('进入练习场', 'Enter Playground')}
                <Icon name="arrow" size={21} />
              </a>
              <p className="hint">
                {t('使用模拟订单，全程无需钱包。', 'Try a simulated order without a wallet.')}
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
