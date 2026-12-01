import Modal from '@leafygreen-ui/modal';
import Code from '@leafygreen-ui/code';
import { Subtitle } from '@leafygreen-ui/typography';

// Query vectors are thousands of numbers long; show their length instead.
function filterQueryVectors(obj) {
    if (Array.isArray(obj)) {
        return obj.map(filterQueryVectors);
    } else if (obj && typeof obj === 'object') {
        return Object.fromEntries(
            Object.entries(obj).map(([k, v]) => 
                k === 'queryVector' && Array.isArray(v)
                    ? [k, `[Array of length ${v.length}]`]
                    : [k, filterQueryVectors(v)]
            )
        );
    }
    return obj;
}

// Focus would otherwise land on the Code copy button and open its tooltip; while
// a popover is open the Modal ignores Escape and the first click on the close button.
const CLOSE_BUTTON = '[aria-label="Close modal"]';

function JsonModal({open, setOpen, title=null, json}){
    return (
        <Modal open={open} setOpen={setOpen} initialFocus={CLOSE_BUTTON}>
            {title
                ? <>
                    <Subtitle>{title}</Subtitle>
                    <p>(press &apos;ESC&apos; to close)</p>
                </>
                : <></>
            }
            <Code language={'javascript'}>
                {json ? JSON.stringify(filterQueryVectors(json),null,2) : "" }
            </Code>
        </Modal>
    )
}

export { filterQueryVectors };
export default JsonModal;
