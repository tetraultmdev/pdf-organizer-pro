import { Router, type IRouter } from "express";
import healthRouter from "./health";
import documentsRouter from "./documents";
import foldersRouter from "./folders";

const router: IRouter = Router();

router.use(healthRouter);
router.use(documentsRouter);
router.use(foldersRouter);

export default router;
