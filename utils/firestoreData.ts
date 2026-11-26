/** 선택 필드가 undefined이면 Firestore가 저장 전체를 거부한다. */
export function withoutUndefined<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map(item => item === undefined ? null : withoutUndefined(item)) as T;
    }
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value)
            .filter(([, item]) => item !== undefined)
            .map(([key, item]) => [key, withoutUndefined(item)])) as T;
    }
    return value;
}
