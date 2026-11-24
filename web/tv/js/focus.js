/**
 * フォーカス管理(設計書 4.2・4.3)。
 *
 * 画面ごとの focusMap(4.3 の移動表を写したもの)を受け取り、矢印キーでどこへ
 * フォーカスを移すかを決める。移動先は座標ではなく、グループと移動表で決める(4章)。
 *
 * focusMap の形
 *   {
 *     initial: "cards",                    // 最初にフォーカスするグループ(4.2 の1)
 *     groups: {
 *       cards: {
 *         items: function () { ... },      // そのグループの要素(表示中のものだけ)を並び順で返す
 *         columns: 3,                      // 列の数。"row" なら横一列
 *         span: function (el) { ... },     // 要素が何列分の幅か(省略時は 1)
 *         edges: { up: "tabs", left: "scenes" },  // 端からどのグループへ移るか。ないものは「動かない」
 *         entry: function (fromGroup, items) { ... }, // 初めて入るときの要素の位置(省略時は 0)
 *         onEnter: function (el) { ... },  // 決定キーの動作
 *         onKey: function (action, el) { ... }, // 要素ごとのキーの処理(スライダーの←→など)。処理したら true
 *       },
 *     },
 *     onAction: function (action, current) { ... },  // 矢印・決定以外のキー(戻る・カラーボタン)
 *   }
 */

/** フォーカス中の要素に付けるクラス(css/main.css) */
export var FOCUS_CLASS = "is-focused";

/** キーを押し続けたときのリピートを間引く間隔(4.2 の7) */
export var REPEAT_INTERVAL_MS = 150;

var DIRECTIONS = ["up", "down", "left", "right"];

/**
 * 並び順と幅から、各要素が何行目・何列目にあるかを決める。
 * CSS グリッドの自動配置と同じく、左上から順に詰め、入らなければ次の行へ送る。
 * @param {number[]} spans 各要素が何列分の幅か
 * @param {number} columns 列の数
 * @returns {{row: number, col: number, span: number}[]}
 */
export function layout(spans, columns) {
	var positions = [];
	var row = 0;
	var col = 0;
	for (var i = 0; i < spans.length; i++) {
		var span = Math.min(spans[i], columns);
		if (col + span > columns) {
			row += 1;
			col = 0;
		}
		positions.push({ row: row, col: col, span: span });
		col += span;
		if (col >= columns) {
			row += 1;
			col = 0;
		}
	}
	return positions;
}

/** 指定した行・列にある要素の位置。なければ -1 */
function itemAt(positions, row, col) {
	for (var i = 0; i < positions.length; i++) {
		var p = positions[i];
		if (p.row === row && col >= p.col && col < p.col + p.span) {
			return i;
		}
	}
	return -1;
}

/**
 * その行で、指定した列に一番近い左側の要素の位置。
 * 下(上)の行の同じ列に要素がないときに使う(docs/questions.md Q-UI-02)。
 */
function nearestInRow(positions, row, col) {
	var best = -1;
	for (var i = 0; i < positions.length; i++) {
		var p = positions[i];
		if (p.row === row && p.col <= col && (best === -1 || p.col > positions[best].col)) {
			best = i;
		}
	}
	return best;
}

/**
 * グループの中で、指定した向きの隣の要素の位置を返す。
 * グループの端で、その向きに要素がなければ -1(4.2 の3:反対側へはループしない)。
 * 幅が2列以上の要素は、いちばん左の列の位置として上下に動く(4.3:PC から↑で2列目)。
 * @param {{row: number, col: number, span: number}[]} positions layout() の結果
 * @param {number} index 今の要素の位置
 * @param {string} direction "up" / "down" / "left" / "right"
 * @param {number} columns 列の数
 * @returns {number}
 */
export function moveInGrid(positions, index, direction, columns) {
	var p = positions[index];
	var lastRow = positions[positions.length - 1].row;
	var next;
	if (direction === "left") {
		return p.col === 0 ? -1 : itemAt(positions, p.row, p.col - 1);
	}
	if (direction === "right") {
		var col = p.col + p.span;
		return col >= columns ? -1 : itemAt(positions, p.row, col);
	}
	if (direction === "up") {
		if (p.row === 0) {
			return -1;
		}
		next = itemAt(positions, p.row - 1, p.col);
		return next !== -1 ? next : nearestInRow(positions, p.row - 1, p.col);
	}
	if (direction === "down") {
		if (p.row === lastRow) {
			return -1;
		}
		next = itemAt(positions, p.row + 1, p.col);
		return next !== -1 ? next : nearestInRow(positions, p.row + 1, p.col);
	}
	return -1;
}

/**
 * フォーカス管理を作る。
 * @param {object} map focusMap(ファイル冒頭の説明を参照)
 * @param {object} [options]
 * @param {function(): number} [options.now] 現在時刻(ms)。テストで差し替える
 * @param {function(HTMLElement, string): void} [options.onFocus] フォーカスが移ったときに呼ぶ
 */
export function createFocusManager(map, options) {
	var opts = options || {};
	var now = opts.now || function () {
		return Date.now();
	};
	var onFocus = opts.onFocus || function () {};

	/** 今のフォーカス { group, element } */
	var current = null;
	/** グループごとに最後に選んでいた要素(4.2 の4) */
	var lastInGroup = {};
	/** 最後にキーを処理した時刻(リピートの間引きに使う) */
	var lastActionAt = -Infinity;

	function group(id) {
		return map.groups[id];
	}

	function itemsOf(id) {
		return group(id).items();
	}

	function columnsOf(id, items) {
		var columns = group(id).columns;
		return columns === "row" ? items.length : columns;
	}

	function spansOf(id, items) {
		var span = group(id).span;
		return items.map(function (el) {
			return span ? span(el) : 1;
		});
	}

	/** 要素にフォーカスを移す */
	function setFocus(id, el) {
		if (current && current.element !== el) {
			current.element.classList.remove(FOCUS_CLASS);
		}
		el.classList.add(FOCUS_CLASS);
		current = { group: id, element: el };
		lastInGroup[id] = el;
		// 読み上げ機能のため、ブラウザのフォーカスも合わせる(8.3)
		if (typeof el.focus === "function" && el.ownerDocument.activeElement !== el) {
			el.focus({ preventScroll: true });
		}
		onFocus(el, id);
	}

	/**
	 * グループに入るときの要素。最後に選んでいた要素がまだ表示中ならそれ、
	 * なければ focusMap の entry で決める(4.2 の4、4.3)
	 */
	function entryOf(id, fromGroup) {
		var items = itemsOf(id);
		if (items.length === 0) {
			return null;
		}
		var remembered = lastInGroup[id];
		if (remembered && items.indexOf(remembered) !== -1) {
			return remembered;
		}
		var entry = group(id).entry;
		var index = entry ? entry(fromGroup, items) : 0;
		return items[index] || items[0];
	}

	/** 矢印キーの処理。動いたら true */
	function move(direction) {
		var id = current.group;
		var items = itemsOf(id);
		var index = items.indexOf(current.element);
		if (index === -1) {
			// 今の要素が隠れた(部屋の切り替えなど)ときは、同じグループの入口へ
			var fallback = entryOf(id, null);
			if (fallback) {
				setFocus(id, fallback);
			}
			return Boolean(fallback);
		}
		var columns = columnsOf(id, items);
		var next = moveInGrid(layout(spansOf(id, items), columns), index, direction, columns);
		if (next !== -1) {
			setFocus(id, items[next]);
			return true;
		}
		var edges = group(id).edges || {};
		var target = edges[direction];
		if (!target) {
			return false;
		}
		var el = entryOf(target, id);
		if (!el) {
			return false;
		}
		setFocus(target, el);
		return true;
	}

	/**
	 * 操作(keymap.js の操作名)を処理する。処理したら true。
	 * @param {string} action "up" / "down" / "left" / "right" / "enter" / "back" / "red" など
	 * @param {boolean} [isRepeat] キーを押し続けたことによるリピートか
	 */
	function handleAction(action, isRepeat) {
		if (!current) {
			return false;
		}
		var t = now();
		if (isRepeat && t - lastActionAt < REPEAT_INTERVAL_MS) {
			return false;
		}
		lastActionAt = t;
		// スライダーの上では←→で値を増減する(4.1)など、グループが先にキーを処理できる
		var onKey = group(current.group).onKey;
		if (onKey && onKey(action, current.element)) {
			return true;
		}
		if (DIRECTIONS.indexOf(action) !== -1) {
			return move(action);
		}
		if (action === "enter") {
			var onEnter = group(current.group).onEnter;
			if (onEnter) {
				onEnter(current.element);
			}
			return true;
		}
		if (map.onAction) {
			map.onAction(action, current);
			return true;
		}
		return false;
	}

	/**
	 * 初期フォーカスを当てる(4.2 の1)。最初のグループが空(データを読み込めなかったなど)のときは、
	 * 要素のある別のグループから始め、必ず1つにフォーカスが当たるようにする
	 */
	function start() {
		var ids = [map.initial].concat(
			Object.keys(map.groups).filter(function (id) {
				return id !== map.initial;
			}),
		);
		for (var i = 0; i < ids.length; i++) {
			var el = entryOf(ids[i], null);
			if (el) {
				setFocus(ids[i], el);
				return;
			}
		}
	}

	/** 要素がどのグループに属するか。属さなければ null */
	function groupOf(el) {
		var ids = Object.keys(map.groups);
		for (var i = 0; i < ids.length; i++) {
			if (itemsOf(ids[i]).indexOf(el) !== -1) {
				return ids[i];
			}
		}
		return null;
	}

	/**
	 * 指定した要素にフォーカスを移す(マウスで押したときなど)。移せたら true
	 * @param {HTMLElement} el
	 */
	function focusElement(el) {
		if (current && current.element === el) {
			return true;
		}
		var id = groupOf(el);
		if (!id) {
			return false;
		}
		setFocus(id, el);
		return true;
	}

	return {
		start: start,
		handleAction: handleAction,
		focusElement: focusElement,
		groupOf: groupOf,
		/**
		 * 今の要素にもう一度フォーカスを当てる(前の画面に戻ったとき。4.2 の5)。
		 * 要素がなくなっていれば同じグループの入口、それもなければ start と同じ
		 */
		refocus: function () {
			if (current && itemsOf(current.group).indexOf(current.element) !== -1) {
				setFocus(current.group, current.element);
				return;
			}
			var el = current ? entryOf(current.group, null) : null;
			if (el) {
				setFocus(current.group, el);
			} else {
				start();
			}
		},
		current: function () {
			return current;
		},
	};
}
