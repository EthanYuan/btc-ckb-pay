# btc-ckb-pay

[English](README.md) | 简体中文

![一笔比特币付款入块，它的证明打开 CKB 上锁着的箱子，箱子交出资产](docs/images/banner.svg)

在 Bitcoin 上付原生 BTC，由 CKB 合约交付资产。

买家把 BTC 直接付给卖家。没有跨链，没有包装资产，中间也没有人托管这笔钱。CKB 上的一把 lock 核对这笔付款的 SPV 证明，然后把资产交给买家。证明任何人都可以提交，卖家不用再签名。

> **PoC。** 练习场使用模拟订单。网络模式可读取两条链，尚未登记 Pay 部署。

## 用来做什么

四种用法，可以分开使用：

1. **以 CKB 用户的身份收 BTC。** 在 CKB 上建一张收款请求。付款人付清 BTC 以后，凭证明消费这张请求的那笔 CKB 交易就是回执。
2. **用 BTC 买 CKB。** 买家不需要事先持有 CKB：交货交易由别人提交，手续费从订单 Cell 里出。
3. **用 BTC 买 Spore。**
4. **通过哈希锁互换，不用 SPV。** 对方不配合时，任何一方都能退出。

钱包和市场可独立使用两把 Rust lock 和 [TypeScript SDK](pay-sdk/README.zh-CN.md)。Pay with Bitcoin 在网络模式调用公开接口，练习场单独加载内存客户端。

## 一笔直付怎么进行

![直付的示意图：卖家在 CKB 上锁单，买家在 Bitcoin 上付款并对订单 Cell 作出承诺，任何人凭 SPV 证明在 CKB 上交货。](docs/images/overview.zh-CN.svg)

一单用 1 笔 Bitcoin 交易和 2 笔 CKB 交易。

1. **锁单。** 卖家签一笔 CKB 交易，把资产放到订单 lock 下。条款写在 lock 里：卖家的 BTC 收款脚本、价格、买家的 CKB lock、卖家的取回 lock、最晚付款高度、要求的深度和 SPV 实例。
2. **付款。** 买家先等订单 Cell 达到 24 个 CKB 确认，再签一笔 Bitcoin 交易，付给卖家的脚本，并带一个 `OP_RETURN` 输出，对这一枚订单 Cell 作出承诺。所以一笔付款只对应一张订单，订单出现以前的旧付款也不能拿来用。先等确认是因为承诺里含生成订单 Cell 的 CKB 区块哈希：这个区块被重组、订单在另一个区块重新上链时，已经付出的款交不了货，BTC 也不退。
3. **交货。** 任何人发一笔 CKB 交易，带上付款交易和它的 SPV 证明，不需要卖家和买家的签名。订单 lock 把资产交到买家的 lock，交不到别处。

**钱付给了谁。** 卖家用一个由 Bitcoin 钱包控制的 CKB 地址挂单。首版只支持一种卖家账户：由 Bitcoin 钥匙控制的 OmniLock 地址，钱包用的是原生 SegWit（P2WPKH）地址。Taproot 和其他地址类型暂不支持。买家的客户端从这个 CKB 身份推出 BTC 收款脚本，付款前和订单里写的比对，买家不必相信聊天里贴过来的地址。

**没有人付款时。** 卖家不用签名就能把资产取回。取回有三条路，满足一条即可。

- **等待期满。** 取回交易引用一枚 SPV Client Cell：它已经见到「最晚付款高度加深度」，并且这同一枚 Cell 上链已满整个等待期。等待期从生成这枚 Cell 的区块的时间戳起算，到期与否按 CKB 的中位时间判断。正常情况走这一条。
- **SPV 停更。** 取回交易引用 SPV 的 Info Cell，SPV 每更新一次都会换掉它。存活的这枚 Info Cell 已经存在满订单约定的停更期限时，卖家可以取回，示例里是 3 天。SPV 一更新，这枚 Cell 被换掉，这条路随之关上。
- **兜底时间。** 订单里写定一个时刻，示例是锁单后 30 天。从这一刻起卖家可以取回，不引用 SPV。

## 直付还是哈希锁

| | 直付 | 哈希锁 |
| --- | --- | --- |
| 交易笔数 | Bitcoin 1 笔，CKB 2 笔 | Bitcoin 2 笔，CKB 2 笔 |
| CKB 是否验证 SPV | 是 | 否 |
| 买家付款后还要做什么 | 确认交货交易在卖家最早可以取回的时刻之前上链：自己提交证明，或请人代交。上面三条取回条件里最早成熟的一条，就是卖家最早可以取回的时刻。客户端在付款前显示这三条条件 | 在时限内领取资产 |
| 卖家收款要做什么 | 不用做，BTC 直接到账 | 在时限内凭秘密领取 BTC |
| 付出的 BTC 能否退回 | 不能 | 到期以后买家可以发起退款。知道秘密的卖家在退款确认以前仍然可以领取，哪一笔先确认，BTC 就归谁 |

还有一种按需使用的做法：买家在付款的那一刻选定收件人，把它签进 Bitcoin 交易，订单 lock 验证这个签名。

## 要知道的限制

- **直付的 BTC 退不回来。** 钱直接到了卖家手里。付款晚于最晚付款高度才入块时，卖家照样收到钱，资产仍可以取回。剩下的时间不够时，客户端会拒绝发起付款。
- **有效的付款还要及时交上证明。** 三条取回条件里任何一条成熟以后，交货和取回谁先确认谁生效。三条里只有兜底时间事先确定，所以客户端付款前能显示条件，给不出三个准确的时刻。SPV 的 Client Cell 见到付款自己的入块高度加深度时，证明就可以提交，这可以远早于最晚付款高度，应当立即交货。要等有一枚 Client Cell 见到「最晚付款高度加深度」，CKB 的中位时间此后再走过整个等待期，卖家才能凭等待期取回。客户端从这样一枚 Cell 第一次出现时的中位时间算起，不按某一枚 Client Cell 的区块时间戳；从那时起，页面显示的最晚稳妥时刻取它和兜底时间里较早的一个。证明还取不到时，页面显示等待证明；取得到以后提示立即交货。兜底时间和停更条件一直显示。SPV 在兜底时间前不久才追上这笔付款时，这段时间在兜底时间截止。证明任何人都能代交。
- **买家依赖 SPV 持续更新。** SPV 连续停更满订单约定的期限时，卖家可以取回资产，BTC 不退，示例里这个期限是 3 天。客户端在付款前检查 SPV 是否在更新。订单里另有一个很远的兜底时间，过了它卖家无条件可以取回。
- **用哈希锁时，双方都要按时行动。** 秘密公开以后，拖得太久的一方可能吃亏。两个退款时间各看本链的中位时间，它们之间的间隔是排期时留的余量，不是一定拥有的时间。恢复包证明不了秘密从未公开：客户端在广播领取之前先记下「秘密可能已公开」，导入不带这条记录的恢复包时显示「公开状态未知」。没有广播过的设备只显示「本机未广播」，不显示「秘密未公开」，因为导入过恢复包的另一台设备可能广播过。卖家的客户端一读到秘密就核对并存下来。

## 设计稿

详细设计见 [docs/design.zh-CN.md](docs/design.zh-CN.md)：订单条款、逐笔交易的规则、付款前的客户端检查，以及用例表。目前只有中文稿，英文版等规则稳定以后再出。

## 体验 Pay with Bitcoin

使用 Node.js 22.12 或更高版本和 npm。在仓库根目录依次执行 `make setup-js`、`npm run dev --prefix apps/web`，打开终端显示的地址。点击「练习场」即可模拟购买 Spore 或结清收款请求，也可在地址后加 `?mode=playground&lang=zh-CN` 直接进入。默认的测试网页面尚未配置部署信息，连接不可用时不会切换成模拟订单。

默认使用 Testnet3，顶部可切换 Testnet4 或只读主网。部署后的测试网通过 UniSat 接入 CKB 和 BTC。签名前核对金额、收款脚本、买家授权、各项时限和手续费。Spore 互换面板需要恢复包和独立核实的协议摘要，私钥只保留在页面内存中，请妥善保管原文件。具名钱包、真实 Spore type 和取证服务轮换需在部署后联调。

「场景回放」提供 4 个场景、22 个步骤，包含卖家取回和付款晚到。退出回放后可继续原来的练习。回放链接会记录当前步骤，例如 `?mode=playground&lang=zh-CN&replay=direct-payment&step=waiting-for-proof`。重置、刷新或退出练习场会清空练习进度。练习场不调用钱包或广播交易，配图、链上数据、地址和导出的收款指令均为示例。


在 `apps/web` 里运行 `make check` 可单独检查网页。

## 构建并验证两把 lock

使用 `rust-toolchain.toml` 固定的 Rust 1.100.0、rustfmt、Clippy、RISC-V 目标、Python 3.11+、clang、GNU Make 和 Node.js 22.12+。首次执行 `make setup`。如本地已有两份指定提交，可先执行 `bash scripts/dependencies.sh /path/to/spv /path/to/ccc`。`make preflight` 离线检查合约、SDK、网页和配置，将 RISC-V 二进制、CKB 代码哈希及代码 Cell 最低容量写入 `build/preflight-testnet/`。如需生成 ckb-cli 部署配置，将部署人的 20 字节公开 secp lock args 传给 `python3 scripts/preflight.py --lock-args PUBLIC_LOCK_ARGS`，进入上述目录核对。以上命令均不签名、不部署。部署后再登记已核实的链上 outpoint 和 SPV 实例。

同一次检查也会生成 `build/preflight-testnet4/`。传入 `--network testnet4` 可选择该配置。`make e2e` 只读核对两条链。

两把 lock 的手续费硬上限均为 100,000,000 shannon。版本字节为 0。联合类型第一项放付款证明或带长度的秘密，第二项放空 Molecule 表。CKB 区块时间以毫秒计，计算最早绝对 since 时先向上取整到秒，再加等待时间。

## 进度

| 里程碑 | 状态 |
| --- | --- |
| 订单 lock：一张收款请求和它的回执 | SPV 交货和三条取回路径已在 CKB-VM 验证 |
| 买 CKB，买 Spore | 已在 CKB-VM 验证收件人、容量、type 与 data |
| [公开接口示例](pay-sdk/test/flow.mjs) | 离线串联收款请求、购买并花出第一笔 CKB、购买 Spore 和付款时指定收件人 |
| [TypeScript SDK](pay-sdk/README.zh-CN.md) | 已离线验证 CCC 签名、付款检查、恢复、交货与回执查询 |
| Pay with Bitcoin 网页 | 作品订单、收款请求、钱包核对、回执、取回、互换恢复和独立练习场回放 |
| 切换网络 | Testnet3、Testnet4、Mainnet 分别[配置清单与节点](tools/deliver/README.zh-CN.md)，均未登记 Pay 部署 |
| 代交工具 | [按网络配置构造、提交、监看并查询回执](tools/deliver/README.zh-CN.md) |
| 哈希锁 | 已离线验证 CKB-VM 领取与退款、Bitcoin 签名和[关页恢复](pay-sdk/README.zh-CN.md#不依赖-spv-的-spore-互换) |
| 付款时选定收件人 | 已在 CKB-VM 核验 P2WPKH 授权 |
| 公开出售 Spore | 已规定[卖单条款、竞争购买与撤单](docs/design.zh-CN.md#8-公开预签卖单) |
| 公开成交和撤单证明 | 订单锁核对共同出点、买家授权和原作品去向（O-01 至 O-07、O-12、O-13）。 |
| 公开报价 | 重建卖家预签模板，买家只签出资输入，用 CCC 核对实际花费（O-01、O-03 至 O-06、O-09、O-12）。 |
| 公开卖单结算 | 仅在明确支持的部署锁定 Spore，按出点恢复并核对成交或撤单（O-01、O-02、O-07、O-10、O-14）。 |
| 发布报价 | 核对卖家，本地登记专用 BTC 输出，锁单确认后再预签（O-08、O-09）。 |
| 买入或撤单 | 核对作品、手续费、找零和收件人，广播前保存完整交易（O-09、O-10、O-12、O-14）。 |
| SDK 与合约交叉验证 | 两种公开卖单交易使用 SDK 见证和本地重建的区块证明在 CKB-VM 执行（O-12）。 |
| 公开卖单练习 | 模拟两人购买与卖家撤单。任选一笔先确认，再凭证明交付，全程不需要钱包（O-12、O-14）。 |
| 网络卖单操作 | 按出点查单，独立核对报价，预览签名，在支持的测试网提交证明（O-08 至 O-10、O-14）。 |

## 目录

```txt
contracts/pay-order-lock/   订单 lock：凭付款证明交货，到期取回
contracts/htlc-lock/        哈希锁
schemas/                    订单条款、付款证明、哈希锁条款
pay-sdk/                    供 CCC 钱包和市场使用的 TypeScript SDK
tools/deliver/              监看订单，替买家提交交货
apps/web/                   Pay with Bitcoin 的网络和练习场客户端
deployments/                部署信息：网络、lock 的地址、SPV 实例
docs/                       订单条款、交易结构、付款前检查
```

## 依赖

- [准备脚本](scripts/dependencies.sh)固定了贡献 fork 中的 [Rust 验证库和向量](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/fd8ba4257020306c6bae466b0748bd1e42325de0/verification)及 [CCC Bitcoin 包](https://github.com/Chengxing-Alter-Ego/ccc/tree/28fac9297c862645996d7db9d7d90fe388b0c49a/packages/bitcoin)，构建前逐字节比对两份 BTCC 测试向量。
- Spore 合约和 OmniLock，都已部署在 CKB 上。
- CKB 上已部署的 SPV 实例，和它的取证服务。哈希锁不需要它。

## 许可证

[MIT](LICENSE)
