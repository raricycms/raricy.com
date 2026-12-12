// Both files exercise the same three host-registered commands.
export const ARCHIVE_SOURCE = `<flow id="archive-041" start="intake">
<scene id="intake">

## 01 · 交接窗口

凌晨一点十七分，档案库的打印机吐出了一张空白访客单。纸背有一道湿指印，正好压在你昨天写下的签名上。

值班员把单子折好，推过防爆玻璃：「今天进来的人都带着昨天的笔迹。进去以前，先看门口的三条交接记录。」

> 临时权限：经办人可以翻阅书面记录，不得删除原档。

<choice to="hall" label="签收交接单，进入走廊">

</scene>

<scene id="hall">

## 02 · 走廊

左边档案室的灯还亮着，右边监控室却挂着「有人」的牌子。墙上的电子钟与手表相差三分钟；你等了一会儿，发现只有墙钟在往后走。

墙上夹着一张进度表。昨夜的值班员在「封存」下打了勾，又用铅笔写了一个问号。

<choice to="records" label="去档案室，找昨夜的原始记录">

<choice to="control" label="去监控室，听录音">

</scene>

<scene id="records">

## 03 · 档案室

卷宗编号是 041。正本第一页记载：记录员离开时，调查对象没有说话。紧贴正本的副本却褪色得更厉害；最后一行还看得见两个字：「在场」。

你从磁带盒下面抽出一张蓝卡。正面写着 041，背面只有一个用圆珠笔描粗的时间。

<accordion label="查看档案附件">
<disclosure label="蓝卡背面">

**01:14**。旁边压着一笔小字：「不在监控记录里，不等于没有发生。」

</disclosure>
</accordion>

<choice to="hall" label="收下蓝卡，再回走廊" grant="blue-card" unless="blue-card">

<choice to="hall" label="空手离开档案室">

</scene>

<scene id="control">

## 04 · 监控室

屏幕上，一个穿制服的人坐在桌边。你把音量推高才听清：他念的是现场的人数，每念一次，画面里的椅子就少一把。到最后一把椅子时，录像跳过三分钟。

控制台能调出另一卷未剪辑的录音，但必须用纸质交接卡核对编号。现在你可以就此封存，也可以继续追查。

<choice to="tape" label="出示蓝卡，调出原始录音" needs="blue-card">

<choice to="seal" label="按值班规定，封存当前档案">

<choice to="hall" label="先回走廊">

</scene>

<scene id="tape">

## 05 · 原始录音

01:14 有三个人说话：值班员，一个不在登记簿上的访客，另一个人只能听见他把杯子放回桌面。

「你们分别写下自己在场，别替别人写真名。」访客说，「一旦只留下合订本，没有人能证明原来不是一句话。」

音轨末尾就是杯子的声音。你突然听懂墙钟为何慢了三分钟：录音并没有缺页，跳过去的那一段只在监控里被删了。

<choice to="witness" label="保留两份独立记录，提交见证">

<choice to="seal" label="不把录音带出机房，仍按规定封存">

</scene>

<scene id="seal">

## 结局 · 空白归档

你把正本和副本装进同一只袋子，写上「无异常」。交接结束的时间是 01:17。打印机吐出明天的访客单，上面已经印好了你的签名。

玻璃后的值班员没有接单。他抽出一张空白纸，在右下角轻轻写了一行：「独立见证：零份。」

</scene>

<scene id="witness">

## 结局 · 两份证词

你没有改正本。你把蓝卡和原始录音登记为独立附件，又另写一份说明：你只为亲耳听见的三秒钟作证。

封袋时，墙钟继续走到 01:18。值班员把其中一份副本递给你。原档里的旧签名没有消失，但右下角第一次多出一行：「此处曾有两个人独立记下同一个声音。」

</scene>
</flow>
`;

// Idealized analytical example: the given Ksp is part of the exercise.
export const CHEMISTRY_SOURCE = `<flow id="chemistry-ksp" start="question">
<scene id="question">

## 氯化银开始沉淀了吗？

把 **10.0 mL、4.0 × 10⁻⁵ mol/L** 的硝酸银溶液和等体积、等浓度的氯化钠溶液混合。给定氯化银的溶度积 Ksp = 1.8 × 10⁻¹⁰。按题设忽略活度系数与体积变化以外的影响。

先想混匀、尚未析出沉淀的瞬间：哪一步决定有没有沉淀？

<choice to="dilution" label="两种离子都是原浓度，直接相乘">

<choice to="comparison" label="先把两种浓度减半；离子积更大，所以不沉淀">

<choice to="solution" label="先算混合后的离子积，再与溶度积比较">

</scene>

<scene id="dilution">

## 补课 · 先认清混合体积

银离子最初只在 10.0 mL 里，混合后分布在 20.0 mL 里；氯离子也是。反应前两者都减半，离子积是 **4.0 × 10⁻¹⁰**，不是原浓度直接相乘的 **1.6 × 10⁻⁹**。

这道题即使漏算稀释也会猜对方向，但离子积错了四倍。若换一个临界附近的数值，结论就可能反过来。

<choice to="retry" label="记住稀释规则，再判断" grant="dilution">

</scene>

<scene id="comparison">

## 补课 · 比较的方向

当离子积 **Q > Ksp**，溶液过饱和，生成沉淀会降低溶液中的离子浓度，让离子积向溶度积靠近。反过来，**Q < Ksp** 才不析出沉淀。

这和「题目正在问起始方向」有关，不是说一析出就把其中某种离子耗光。

<choice to="retry" label="带着过饱和判据再判断" grant="comparison">

</scene>

<scene id="retry">

## 再判断一次

两份等体积溶液一混，各自的起始浓度都变为 2.0 × 10⁻⁵ mol/L。现在拿这个数值去比，而不是用试剂瓶上的浓度。

<choice to="solution" label="离子积是 4.0 × 10⁻¹⁰，大于溶度积，开始沉淀">

<choice to="question" label="回题面，对照原始数据">

</scene>

<scene id="solution">

## 结论 · 开始沉淀

Q = (2.0 × 10⁻⁵)² = **4.0 × 10⁻¹⁰ > Ksp**，所以按平衡判据，氯化银会开始析出。

若要继续求析出多少，还得根据剩余游离离子的平衡浓度列物料守恒。这一题只要求起始方向。

</scene>
</flow>
`;
