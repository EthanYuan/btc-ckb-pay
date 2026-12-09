# 通过 CCC 接入 Pay

[English](README.md)

按[仓库说明](../README.zh-CN.md)准备本地 TypeScript 包。钱包、网站或卖家可以直接分享订单 outpoint 和报价。SDK 使用 CCC signer 和 client，不包含钱包密钥、网页、撮合或后台进程。接入方自行选定可信的网络配置、报价与收件人。不可从订单链接导入部署信息。

## 直付流程

仓库根目录运行 `npm test --prefix pay-sdk`。[完整调用示例](test/flow.mjs)使用包的公开入口，演示双方签名、关页后恢复、交付、查回执和买家签名花出第一笔 CKB。CCC 和 Bitcoin 签名使用临时生成的密钥。示例在内存中模拟节点、取证和确认。单独的 CKB-VM 测试验证链上规则。

1. 读取公开部署清单和对应的[本机节点配置](../tools/deliver/README.zh-CN.md)，调用 `connectProfile(manifest, nodes)` 得到 profile，再用 `networkClient(profile)` 创建钱包使用的 client。通过异步函数 `walletGenesis` 独立读取钱包当前的 Bitcoin 网络。地址前缀无法区分各条测试链，无法判断时停止。配置里未登记部署时只能诊断网络。
2. 构造 `Draft` 和 `Quote`。金额用 bigint，分别以聪和 shannon 计。卖家用压缩公钥对应的 Bitcoin OmniLock 和原生 SegWit 地址。收款请求的付款人哈希全零，收件和取回都用卖家 lock，双方核对备注。买卖订单指定买家 P2WPKH 哈希，核对具体 Spore、CKB 最低净收或 xUDT 类型与数量。模式 1 在付款时承诺买家指定的收件 lock。依次调用 `prepareOrder(session, draft, quote, source)` 和 `submit(signer.client, signed)`，记下第 0 号输出的 outpoint。
3. 钱包提供可用 UTXO 和完整前序交易。用持久存储保存收款指令。签名前展示金额、收件人、选币、手续费、找零、期限和三条取回条件。SPV 停更过久或到达兜底时间时，卖家可取回未交付的资产，买家已付 BTC 不退。

```ts
import * as pay from "@btc-ckb/pay"

const btc = new pay.Esplora(profile)
const session = { profile, signer, walletGenesis, btc }
const request = { ...session, point, quote, funds, fee, storage, confirmed: false }
const review = await pay.reviewPayment(request)
// 展示 review.checks 和 review.plan.instruction。第 10 项等待用户确认。
if (approved) {
  const record = await pay.pay({ ...request, confirmed: true })
  const job = pay.relayJob(review.plan, record.txid, feeShannons)
  // 用户同意后可交给独立的代交工具。
}
```

4. 重新打开时调用 `recover(profile, client, btc, point, storage, recipient)`，核对生成区块、已确认的 CKB 花费、包含交易池的付款历史和原输入去向。即使广播超时，本机已记下的交易 ID 也会阻止重复付款。查清替换和冲突后再处理记录。模式 1 导出时保留完整收件 lock。请求已收回时要另查 BTC。只查 CKB 回执用 `receipt(client, order)`。
5. 用已匹配的付款 ID 调用 `deliveryState`，再调用 `prepareDelivery(profile, client, btc, point, txid, feeShannons, recipient)`。健康检查核对取证服务、位置、深度和实例，无法担保将来能取到证明。CKB 执行 lock 时验证包含证明。Client 轮换后重新构造。取回用 `reclaimState` 和 `prepareReclaim` 查看等待、停更和兜底条件。用 `submit` 在 CKB 上预执行并广播，另查确认结果。
6. 页面关闭后停止执行，买家可以回来继续，也可以让独立的[代交工具](../tools/deliver/README.zh-CN.md)持任务重试。无需部署 Pay 服务器，仍要有能查历史的 CKB 节点、Bitcoin Esplora 和指定的证明服务。网页接入时需检查跨域访问和服务可用性。

包从本地源码构建，未发布。离线测试使用注入的客户端和临时生成的密钥。在仓库根目录运行 `node pay-sdk/scripts-network.mjs config/pay.testnet.json` 可只读核对真实网络和高度。具名钱包签名、部署后的订单全流程和真实 Spore 转移还需联调。

## 不依赖 SPV 的 Spore 互换

`SwapConfig` 只需网络名、两条链的创世哈希和已登记的 Spore 与哈希锁代码，无需证明服务或直付订单锁。独立核对两条链。通过具备持久存储能力的安全保管设施实现 `Journal`。恢复包含有私钥，还可能含秘密。加密后单独保管，不写日志，不发给交易对手或代交工具。

1. 双方各自在本机调用 `party`，只交换公钥和买家的秘密哈希。用实际 Spore 调用 `agree`，独立比对 `agreementHash`。双方分别调用 `newBundle`，私下导出，锁款前再用 `verifyBackup` 读回核对。摘要按源码约定的字段顺序生成名称和值的二元组数组，对 UTF-8 JSON 取 CKB 哈希。
2. 买家用普通钱包按 `fundingRequest` 指定的金额和 P2WSH 地址付款。用两个客户端调用 `reopenSwap`，按脚本定位，核对替换，遇到多个匹配项时提示核对。若 `backupChanged` 为真，重新导出。每次操作都重新读链和调用 `clocks`。卖家在两小时内核对锁款，确认距 CKB 退款至少还有三小时，依次调用 `sporeDeposit`、`fundAndSign` 和 `submit`。
3. 买家等 24 个 CKB 确认。按本机时钟和 CKB 最新区块时间中较晚的一个，`claimSpore` 在 CKB 退款前一小时停止发起领取。它在交出 witness 之前持久记下秘密可能已公开，涵盖 RPC 预执行。卖家可把交易池中的领取交易 ID 交给 `observeClaim`，或将交易直接交给 `observeSecret`。接入方从钱包、交易对手或节点取得待确认交易或 ID。已上链的领取可在重新打开时找到。卖家立即保存已核验的秘密，用 `bitcoinSpend` 和 `broadcastBitcoin` 领取 BTC，必要时提高手续费重建交易。
4. CKB 中位时间达到约定后八小时，用 `refundSpore` 取回作品。Bitcoin 中位时间严格超过约定后十六小时，买家用自己的恢复包调用 `bitcoinSpend` 退款。两条链分别判断谁实际领走了资产。即使 CKB 领取交易消失，秘密也可能已公开，双方可能争抢 BTC。各设备都要保留提示。本机调用 `loadBundle`，换设备时凭约定的摘要调用 `importBundle`。旧包没有公开记录时显示未知。本机记录连续也只能说明本机未广播。
